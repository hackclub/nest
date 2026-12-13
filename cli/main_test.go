package main

import (
	"fmt"

	"bufio"
	"net"
	"regexp"
	"strings"
	"testing"
)

func TestLegacy(t *testing.T) {

	for cmd, pattern := range map[string]string{"get_port": `^Port [0-9]+ is free to use!$`, "resources": `(?s)^Disk usage: .* GB limit\nMemory usage: .* GB limit$`, "status": "Nest /", "help": "get_port"} {
		out, err := run(strings.Fields(cmd))
		if ok, _ := regexp.MatchString(pattern, out); err != nil || !ok {
			t.Errorf("%s: %s %v", cmd, out, err)
		}
	}
	for cmd, want := range map[string]string{"caddy add foo.com --proxy=65536": "65535", "db create app": "createdb", "setup docker": "Docker", "caddy reload": "automatically", "caddy list --user root": "authenticated"} {
		if _, err := run(strings.Fields(cmd)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", cmd, err)
		}
	}
}
func TestSession(t *testing.T) {
	dir := t.TempDir()
	if _, err := sessionCall(dir, "domains-info", map[string]any{}); err == nil {
		t.Fatal("accepted disconnected session")
	}
	listener, err := net.Listen("unix", dir+"/nest-cli-test.sock")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		conn, e := listener.Accept()
		if e != nil {
			return
		}
		defer conn.Close()
		req, _ := bufio.NewReader(conn).ReadString('\n')
		if !strings.Contains(req, `"proxy":3000`) {
			t.Error("missing port")
		}
		fmt.Fprintln(conn, `{"data":"Domain added: example.com, proxy: 3000"}`)
	}()
	out, err := sessionCall(dir, "domains-add", map[string]any{"domain": "example.com", "proxy": 3000})
	if err != nil || !strings.HasPrefix(out, "Domain added:") {
		t.Fatal(out, err)
	}
}
