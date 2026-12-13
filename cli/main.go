package main

import (
	"errors"
	"fmt"
	"net"
	"os"
	"strconv"
	"strings"
	"syscall"
)

const usage = `nest [status]                     Show container resources
nest resources                    Show disk and memory usage
nest get_port                     Find a free local TCP port
nest ports                        List listening TCP ports
nest caddy list                   List domains
nest caddy add DOMAIN [--proxy PORT]
nest caddy rm DOMAIN              Remove a domain
nest backups                      List backups
nest db create NAME               PostgreSQL migration help
nest setup docker                 Docker migration help
nest docs                         Show Nest guides`

func main() {
	out, err := run(os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, "nest:", err)
		os.Exit(1)
	}
	fmt.Println(out)
}

func run(args []string) (string, error) {
	if len(args) == 0 {
		args = []string{"status"}
	}
	for _, a := range args {
		if a == "--help" || a == "-h" {
			return usage, nil
		}
	}
	if len(args) == 1 {
		switch args[0] {
		case "help":
			return usage, nil
		case "docs":
			return "https://guides.hackclub.app/", nil
		case "get_port":
			l, err := net.Listen("tcp4", "127.0.0.1:0")
			if err != nil {
				return "", err
			}
			defer l.Close()
			return fmt.Sprintf("Port %d is free to use!", l.Addr().(*net.TCPAddr).Port), nil
		case "resources", "status":
			out, err := resources()
			if args[0] == "status" {
				host, _ := os.Hostname()
				out = "Nest / " + host + "\n" + out + "\nRun nest help for commands."
			}
			return out, err
		case "ports":
			return ports()
		case "backups":
			return call("backup-info", map[string]any{})
		}
	}
	if len(args) == 3 && args[0] == "db" && args[1] == "create" {
		return "", errors.New("shared PostgreSQL has retired. With PostgreSQL running in your container, run createdb NAME as a database owner")
	}
	if len(args) == 2 && args[0] == "setup" && args[1] == "docker" {
		return "", errors.New("configure Docker inside your own container. See https://docs.docker.com/engine/security/rootless/")
	}
	if args[0] == "caddy" || args[0] == "domains" {
		return domains(args[1:])
	}
	return "", errors.New(usage)
}

func domains(args []string) (string, error) {
	params := map[string]any{}
	for _, a := range args {
		if a == "--user" || strings.HasPrefix(a, "--user=") {
			return "", errors.New("domains belong to the authenticated account. Omit --user")
		}
	}
	if len(args) == 1 {
		switch args[0] {
		case "list":
			return call("domains-info", params)
		case "reload":
			return "", errors.New("Nest automatically syncs domain changes. Manual reload is no longer available")
		}
	}
	if len(args) < 2 {
		return "", errors.New(usage)
	}
	params["domain"] = args[1]
	if (args[0] == "rm" || args[0] == "remove") && len(args) == 2 {
		return call("domains-remove", params)
	}
	if args[0] != "add" {
		return "", errors.New(usage)
	}
	switch {
	case len(args) == 2:
	case len(args) == 3 && strings.HasPrefix(args[2], "--proxy="):
		args = []string{"add", args[1], "--proxy", strings.TrimPrefix(args[2], "--proxy=")}
	case len(args) == 4 && args[2] == "--proxy":
	default:
		return "", errors.New(usage)
	}
	if len(args) == 4 {
		raw := strings.TrimPrefix(strings.TrimPrefix(args[3], "localhost:"), "127.0.0.1:")
		port, err := strconv.ParseUint(raw, 10, 16)
		if err != nil || port == 0 {
			return "", errors.New("--proxy requires a local port from 1 to 65535")
		}
		params["proxy"] = port
	}
	return call("domains-add", params)
}

func resources() (string, error) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs("/", &stat); err != nil {
		return "", err
	}
	data, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return "", err
	}
	mem := map[string]uint64{}
	for _, line := range strings.Split(string(data), "\n") {
		f := strings.Fields(line)
		if len(f) >= 2 {
			mem[f[0]], _ = strconv.ParseUint(f[1], 10, 64)
		}
	}
	total, free := mem["MemTotal:"], mem["MemAvailable:"]
	if total == 0 || free > total {
		return "", errors.New("invalid /proc/meminfo")
	}
	block := float64(stat.Bsize) / (1 << 30)
	return fmt.Sprintf("Disk usage: %.2f GB used out of %.2f GB limit\nMemory usage: %.2f GB used out of %.2f GB limit", float64(stat.Blocks-stat.Bfree)*block, float64(stat.Blocks)*block, float64(total-free)/(1<<20), float64(total)/(1<<20)), nil
}

func ports() (string, error) {
	seen := map[uint16]bool{}
	for _, path := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
		data, err := os.ReadFile(path)
		if os.IsNotExist(err) && strings.HasSuffix(path, "6") {
			continue
		}
		if err != nil {
			return "", err
		}
		for _, line := range strings.Split(string(data), "\n") {
			f := strings.Fields(line)
			if len(f) < 4 || f[3] != "0A" {
				continue
			}
			_, raw, _ := strings.Cut(f[1], ":")
			if n, err := strconv.ParseUint(raw, 16, 16); err == nil {
				seen[uint16(n)] = true
			}
		}
	}
	var out []string
	for p := 1; p <= 65535; p++ {
		if seen[uint16(p)] {
			out = append(out, strconv.Itoa(p))
		}
	}
	if len(out) == 0 {
		return "No listening TCP ports.", nil
	}
	return strings.Join(out, "\n"), nil
}
