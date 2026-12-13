package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

const endpoint = "https://dashboard.hackclub.app/api/mcp"

func call(name string, args map[string]any) (string, error) {
	token := os.Getenv("NEST_ACCESS_TOKEN")
	if token == "" {
		return "", errors.New("set NEST_ACCESS_TOKEN to a Nest OAuth access token for " + endpoint)
	}
	client := &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return invoke(client, endpoint, token, name, args)
}

// Mocinno creates a stateless MCP server for each request.
func invoke(client *http.Client, url, token, name string, args map[string]any) (string, error) {
	data, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
	if err != nil {
		return "", err
	}
	req, err := http.NewRequest("POST", url, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	res, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", fmt.Errorf("Nest API returned %s", res.Status)
	}
	body := io.LimitReader(res.Body, 4<<20)
	if strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
		scan := bufio.NewScanner(body)
		scan.Buffer(nil, 4<<20)
		for scan.Scan() {
			if line, ok := strings.CutPrefix(scan.Text(), "data:"); ok && strings.TrimSpace(line) != "" {
				return decode(name, []byte(line))
			}
		}
		if err := scan.Err(); err != nil {
			return "", err
		}
		return "", io.ErrUnexpectedEOF
	}
	raw, err := io.ReadAll(body)
	if err != nil {
		return "", err
	}
	return decode(name, raw)
}

func decode(name string, raw []byte) (string, error) {
	var reply struct {
		Error  *struct{ Message string }
		Result struct {
			IsError bool
			Content []struct{ Text string }
		}
	}
	if err := json.Unmarshal(raw, &reply); err != nil {
		return "", err
	}
	if reply.Error != nil {
		return "", errors.New(reply.Error.Message)
	}
	if len(reply.Result.Content) == 0 {
		return "", errors.New("empty Nest response")
	}
	text := reply.Result.Content[0].Text
	// Domain verification and ownership failures also arrive as successful tool calls.
	if !reply.Result.IsError {
		switch name {
		case "domains-add":
			if strings.HasPrefix(text, "Domain added: ") {
				return text, nil
			}
		case "domains-remove":
			if strings.HasPrefix(text, "Domain removed: ") {
				return text, nil
			}
		default:
			var out bytes.Buffer
			if json.Indent(&out, []byte(text), "", "  ") == nil {
				return out.String(), nil
			}
		}
	}
	return "", errors.New(text)
}
