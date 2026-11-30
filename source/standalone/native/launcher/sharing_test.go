package main

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Each HTTP client has its own TCP source address and cookie jar. The virtual
// subnet makes the same tests runnable on CI machines without a Wi-Fi adapter.
func phoneClient(src string) *http.Client {
	jar, _ := cookiejar.New(nil)
	dial := &net.Dialer{LocalAddr: &net.TCPAddr{IP: net.ParseIP(src)}, Timeout: 2 * time.Second}
	return &http.Client{Jar: jar, Transport: &http.Transport{DialContext: dial.DialContext, Proxy: nil}, Timeout: 120 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}
func callTest(t *testing.T, c *http.Client, method, url, origin, body string, want int) string {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != want {
		t.Fatalf("expected %d, got %d: %s", want, resp.StatusCode, raw)
	}
	return string(raw)
}
func shareFixture(t *testing.T, age time.Duration) (string, *engine) {
	t.Helper()
	root := os.Getenv("COMPOST_TEST_MODEL_ROOT")
	e := &engine{root: root, webroot: root, tag: "qwen3:0.6b-q3_k_m", client: &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: 100 * time.Second}}
	if root != "" {
		inv, err := parseInventory(root)
		if err != nil {
			t.Fatal(err)
		}
		v, err := loadVectors(root, "prototypes.js", inv.Hash)
		if err != nil {
			t.Fatal(err)
		}
		e.shared = &inv
		e.vectors = v
	} else {
		root = t.TempDir()
		if err := os.WriteFile(filepath.Join(root, "index.html"), []byte("<html><head></head><body>퇴비 비교실</body></html>"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	_, subnet, _ := net.ParseCIDR("127.0.0.0/24")
	share := &sharing{lifetime: age, addresses: func() ([]localAddress, error) {
		return []localAddress{{Address: "127.0.0.2", Label: "test Wi-Fi", subnet: subnet}}, nil
	}}
	ln, err := loopback()
	if err != nil {
		t.Fatal(err)
	}
	desktop := &app{root: root, host: ln.Addr().String(), model: e, busy: make(chan struct{}, 1), sharing: share}
	srv := newServer(desktop)
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close(); share.close(); e.close() })
	return "http://" + desktop.host, e
}
func TestPhonePairing(t *testing.T) {
	pc, e := shareFixture(t, 30*time.Minute)
	desktop, mobile, second := phoneClient("127.0.0.1"), phoneClient("127.0.0.3"), phoneClient("127.0.0.4")
	endpoint := pc + "/phone-sharing"
	state := func(action string) phoneState {
		data := callTest(t, desktop, "POST", endpoint, pc, `{"action":"`+action+`"}`, 200)
		var v phoneState
		if err := json.Unmarshal([]byte(data), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	if state("status").Enabled {
		t.Fatal("enabled at startup")
	}
	callTest(t, desktop, "POST", endpoint, "http://other.invalid", `{"action":"enable"}`, 403)
	callTest(t, desktop, "POST", endpoint, pc, `{"action":"enable","address":"8.8.8.8"}`, 409)
	invite := state("enable")
	if !invite.Enabled || invite.URL == "" || invite.Paired {
		t.Fatal("missing invitation")
	}
	origin := strings.Split(invite.URL, "/join/")[0]
	callTest(t, mobile, "GET", origin+"/", "", "", 403)
	callTest(t, mobile, "GET", origin+"/join/WRONG", "", "", 403)
	promptResponse, err := mobile.Get(invite.URL)
	if err != nil {
		t.Fatal(err)
	}
	promptResponse.Body.Close()
	if promptResponse.Header.Get("Referrer-Policy") != "same-origin" {
		t.Fatal("browser form cannot send a usable Origin under a no-referrer policy")
	}
	landing := callTest(t, mobile, "GET", invite.URL, "", "", 200)
	if !strings.Contains(landing, "이 휴대폰 연결하기") {
		t.Fatal("missing confirmation")
	}
	callTest(t, mobile, "POST", invite.URL, "http://other.invalid", "", 403)
	callTest(t, mobile, "POST", invite.URL, origin, "", 303)
	if status := state("status"); !status.Paired || status.URL != "" {
		t.Fatal("one-time invite not consumed")
	}
	callTest(t, second, "POST", invite.URL, origin, "", 403)
	callTest(t, second, "GET", origin+"/", "", "", 403)
	page := callTest(t, mobile, "GET", origin+"/", "", "", 200)
	if !strings.Contains(page, `name="compost-phone-chat"`) || strings.Contains(page, "/phone-ui.js") || strings.Contains(page, `name="compost-native-chat"`) {
		t.Fatal("incorrect mobile rendering")
	}
	callTest(t, mobile, "POST", origin+"/phone-sharing", origin, `{"action":"disable"}`, 405)
	callTest(t, mobile, "GET", origin+"/phone-ui.js", "", "", 404)
	callTest(t, mobile, "GET", origin+"/weights/model.gguf", "", "", 404)
	callTest(t, mobile, "POST", origin+"/local-chat/ask", "http://other.invalid", `{"question":"오늘 날씨"}`, 403)
	got := callTest(t, mobile, "POST", origin+"/local-chat/ask", origin, `{"question":"오늘 날씨"}`, 200)
	if !strings.Contains(got, `"method":"guard"`) {
		t.Fatal(got)
	}
	if e.shared != nil {
		question := `{"question":"후보 A랑 B를 비교하면 어디가 인산을 더 적게 들여오나요?"}`
		result := callTest(t, mobile, "POST", origin+"/local-chat/ask", origin, question, 200)
		var reply answer
		if json.Unmarshal([]byte(result), &reply) != nil || reply.Topic != "comparison" || reply.Method != "model" || reply.Model != e.tag || len(reply.Alternatives) != 2 {
			t.Fatal(result)
		}
		t.Log("paired client actual inference", result)
	}
	if state("disable").Enabled {
		t.Fatal("could not revoke")
	}
	if _, err := mobile.Get(origin + "/"); err == nil {
		t.Fatal("revoked listener reachable")
	}
	invite = state("enable")
	defer state("disable")
	callTest(t, mobile, "GET", strings.Split(invite.URL, "/join/")[0]+"/", "", "", 403)
}
func TestPhoneInviteExpires(t *testing.T) {
	pc, _ := shareFixture(t, 150*time.Millisecond)
	c := phoneClient("127.0.0.1")
	data := callTest(t, c, "POST", pc+"/phone-sharing", pc, `{"action":"enable"}`, 200)
	var v phoneState
	json.Unmarshal([]byte(data), &v)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for {
		data = callTest(t, c, "POST", pc+"/phone-sharing", pc, `{"action":"status"}`, 200)
		if !strings.Contains(data, `"enabled":true`) {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("invite did not expire")
		case <-time.After(20 * time.Millisecond):
		}
	}
	if _, err := c.Get(v.URL); err == nil {
		t.Fatal("expired listener reachable")
	}
}
