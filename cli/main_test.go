package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

func TestLegacy(t *testing.T) {
	t.Setenv("NEST_ACCESS_TOKEN", "")
	for cmd, pattern := range map[string]string{"get_port": `^Port [0-9]+ is free to use!$`, "resources": `(?s)^Disk usage: .* GB limit\nMemory usage: .* GB limit$`, "status": "Nest /", "help": "get_port"} {
		out, err := run(strings.Fields(cmd))
		if ok, _ := regexp.MatchString(pattern, out); err != nil || !ok {
			t.Errorf("%s: %s %v", cmd, out, err)
		}
	}
	for cmd, want := range map[string]string{"caddy add foo.com --proxy 3000": "NEST_ACCESS_TOKEN", "caddy list": "NEST_ACCESS_TOKEN", "caddy rm foo.com": "NEST_ACCESS_TOKEN", "caddy add foo.com --proxy=65536": "65535", "db create app": "createdb", "setup docker": "Docker", "caddy reload": "automatically", "caddy list --user root": "authenticated"} {
		if _, err := run(strings.Fields(cmd)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", cmd, err)
		}
	}
}
func TestDomain(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		if r.Header.Get("Authorization") != "Bearer test" || !strings.Contains(string(data), `"proxy":3000`) {
			t.Error("bad request")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintln(w, `data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"text":"Domain added: example.com, proxy: 3000"}]}}`)
	}))
	defer srv.Close()
	if _, err := invoke(srv.Client(), srv.URL, "test", "domains-add", map[string]any{"domain": "example.com", "proxy": 3000}); err != nil {
		t.Fatal(err)
	}
	if _, err := decode("domains-add", []byte(`{"result":{"content":[{"text":"Domain not verified."}]}}`)); err == nil {
		t.Fatal("accepted failure")
	}
}
