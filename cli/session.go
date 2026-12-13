package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"path/filepath"
	"time"
)

func call(name string, args map[string]any) (string, error) {
	return sessionCall("/run", name, args)
}

func sessionCall(dir, name string, args map[string]any) (string, error) {
	paths, err := filepath.Glob(filepath.Join(dir, "nest-cli-*.sock"))
	if err != nil {
		return "", err
	}
	for _, path := range paths {
		conn, err := net.DialTimeout("unix", path, time.Second)
		if err != nil {
			continue
		}
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(30 * time.Second))
		// Never retry a mutation after sending it to a live session.
		if err := json.NewEncoder(conn).Encode(map[string]any{"name": name, "args": args}); err != nil {
			return "", err
		}
		var reply struct {
			Error string
			Data  json.RawMessage
		}
		if err := json.NewDecoder(io.LimitReader(conn, 4<<20)).Decode(&reply); err != nil {
			return "", err
		}
		if reply.Error != "" {
			return "", errors.New(reply.Error)
		}
		var text string
		if len(reply.Data) > 0 && reply.Data[0] == '"' {
			returnTextErr := json.Unmarshal(reply.Data, &text)
			return text, returnTextErr
		}
		var out bytes.Buffer
		if err := json.Indent(&out, reply.Data, "", "  "); err != nil {
			return "", err
		}
		return out.String(), nil
	}
	return "", errors.New("no active Nest session. Reconnect through Nest SSH or the web terminal")
}
