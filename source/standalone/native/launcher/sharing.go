// The PC controls an optional LAN listener. Its one-time invitation is exchanged
// on the phone for a cookie, before any calculator files or inference are served.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"math/big"
	"mime"
	"net"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

//go:embed phone-ui.js
var phoneScript []byte

//go:embed phone-qr.js
var phoneQR []byte

//go:embed phone-ui.css
var phoneStyle []byte

const inviteAge = 30 * time.Minute
const phoneCookie = "compost_phone"

type localAddress struct {
	Address string `json:"address"`
	Label   string `json:"label"`
	subnet  *net.IPNet
}

func privateInterfaces() ([]localAddress, error) {
	endpoints := []localAddress{}
	interfaces, err := net.Interfaces()
	if err != nil {
		return endpoints, err
	}
	seen := map[string]bool{}
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagPointToPoint != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			n, ok := addr.(*net.IPNet)
			if !ok || n.IP.To4() == nil || !n.IP.IsPrivate() {
				continue
			}
			ones, bits := n.Mask.Size()
			if bits != 32 || ones == 0 || ones >= 31 {
				continue
			}
			ip := n.IP.String()
			if !seen[ip] {
				endpoints = append(endpoints, localAddress{ip, iface.Name, n})
				seen[ip] = true
			}
		}
	}
	// Prefer common wireless interface names when both Wi-Fi and Ethernet exist.
	wireless := func(name string) bool {
		s := strings.ToLower(name)
		return strings.Contains(s, "wi-fi") || strings.Contains(s, "wifi") || strings.HasPrefix(s, "wl") || strings.Contains(s, "무선")
	}
	sort.SliceStable(endpoints, func(i, j int) bool {
		a, b := endpoints[i], endpoints[j]
		if wireless(a.Label) != wireless(b.Label) {
			return wireless(a.Label)
		}
		if a.Label != b.Label {
			return a.Label < b.Label
		}
		return a.Address < b.Address
	})
	return endpoints, nil
}

type sharing struct {
	mu        sync.Mutex
	active    *phoneSession
	addresses func() ([]localAddress, error)
	lifetime  time.Duration
}
type phoneSession struct {
	endpoint                       localAddress
	host, code, secret, pairedFrom string
	timer                          *time.Timer
	server                         *http.Server
	until                          time.Time
	attempts                       int
	attemptWindow                  time.Time
}
type phoneState struct {
	Enabled   bool           `json:"enabled"`
	Addresses []localAddress `json:"addresses"`
	Address   string         `json:"address,omitempty"`
	URL       string         `json:"url,omitempty"`
	ExpiresAt string         `json:"expiresAt,omitempty"`
	Paired    bool           `json:"paired"`
}

func (s *sharing) stateLocked(addresses []localAddress) phoneState {
	result := phoneState{Addresses: addresses}
	if p := s.active; p != nil {
		result.Enabled = true
		result.Address = p.endpoint.Address
		result.ExpiresAt = p.until.UTC().Format(time.RFC3339)
		result.Paired = p.pairedFrom != ""
		if !result.Paired {
			result.URL = "http://" + p.host + "/join/" + p.code
		}
	}
	return result
}
func (s *sharing) stopLocked() {
	if p := s.active; p != nil {
		s.active = nil
		if p.timer != nil {
			p.timer.Stop()
		}
		_ = p.server.Close()
	}
}
func (s *sharing) close() { s.mu.Lock(); defer s.mu.Unlock(); s.stopLocked() }
func (s *sharing) startLocked(a *app, endpoint localAddress) error {
	n, err := rand.Int(rand.Reader, big.NewInt(10_000_000_000))
	if err != nil {
		return err
	}
	secret, err := randomKey()
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", net.JoinHostPort(endpoint.Address, "0"))
	if err != nil {
		return errors.New("선택한 PC 주소를 열 수 없습니다. Wi-Fi 연결을 확인해 주세요.")
	}
	p := &phoneSession{endpoint: endpoint, host: listener.Addr().String(), code: fmt.Sprintf("%010d", n.Int64()), secret: secret, until: time.Now().Add(s.lifetime)}
	mobile := &app{root: a.root, host: p.host, model: a.model, busy: a.busy, phone: true}
	p.server = newServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.mobile(p, mobile, w, r) }))
	s.active = p
	p.timer = time.AfterFunc(s.lifetime, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.active == p {
			s.stopLocked()
		}
	})
	go func() {
		_ = p.server.Serve(listener)
		_ = listener.Close()
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.active == p {
			s.stopLocked()
		}
	}()
	return nil
}
func (s *sharing) control(a *app, w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		problem(w, 405, "PC 화면의 연결 버튼을 이용하세요.")
		return
	}
	if r.Header.Get("Origin") != "http://"+a.host {
		problem(w, 403, "이 PC의 화면에서만 연결을 변경할 수 있습니다.")
		return
	}
	content, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || content != "application/json" {
		problem(w, 415, "PC 화면의 연결 버튼을 이용하세요.")
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1024))
	var req struct{ Action, Address string }
	if err != nil || json.Unmarshal(data, &req) != nil {
		problem(w, 400, "연결 요청을 읽지 못했습니다.")
		return
	}
	addresses, err := s.addresses()
	if err != nil {
		addresses = []localAddress{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	switch req.Action {
	case "enable":
		if s.active == nil {
			var endpoint *localAddress
			for i := range addresses {
				if req.Address == addresses[i].Address || req.Address == "" && i == 0 {
					endpoint = &addresses[i]
					break
				}
			}
			if endpoint == nil {
				problem(w, 409, "사용할 사설 IPv4 주소가 없습니다. PC를 휴대폰과 같은 Wi-Fi에 연결하세요.")
				return
			}
			if err = s.startLocked(a, *endpoint); err != nil {
				problem(w, 503, err.Error())
				return
			}
		}
	case "disable":
		s.stopLocked()
	case "status":
	default:
		problem(w, 400, "지원하지 않는 연결 요청입니다.")
		return
	}
	jsonOut(w, 200, s.stateLocked(addresses))
}
func safeEqual(a, b string) bool {
	return a != "" && b != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}
func (s *sharing) mobile(p *phoneSession, a *app, w http.ResponseWriter, r *http.Request) {
	webHeaders(w)
	from, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil || !p.endpoint.subnet.Contains(net.ParseIP(from)) || r.Host != p.host {
		problem(w, 403, "같은 Wi-Fi에서 PC에 표시된 주소를 이용하세요.")
		return
	}
	if strings.HasPrefix(r.URL.Path, "/join/") {
		s.join(p, w, r, from)
		return
	}
	cookie, err := r.Cookie(phoneCookie)
	s.mu.Lock()
	ok := s.active == p && time.Now().Before(p.until) && from == p.pairedFrom && err == nil && safeEqual(cookie.Value, p.secret)
	s.mu.Unlock()
	if !ok {
		problem(w, 403, "PC의 ‘휴대폰 연결’에서 새 초대 주소를 열어 주세요.")
		return
	}
	a.ServeHTTP(w, r)
}
func (s *sharing) join(p *phoneSession, w http.ResponseWriter, r *http.Request, from string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if s.active != p || !now.Before(p.until) {
		problem(w, 403, "이 연결은 만료되었습니다.")
		return
	}
	if now.Sub(p.attemptWindow) >= time.Minute {
		p.attemptWindow = now
		p.attempts = 0
	}
	if p.attempts >= 12 {
		problem(w, 429, "잠시 후 PC에 표시된 주소로 다시 접속하세요.")
		return
	}
	if !safeEqual(strings.TrimPrefix(r.URL.Path, "/join/"), p.code) {
		p.attempts++
		problem(w, 403, "PC에 표시된 초대 주소를 다시 확인하세요.")
		return
	}
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		// A form POST from a no-referrer document sends Origin: null in some
		// browsers. Preserve same-origin verification without cross-site referrers.
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if r.Method == http.MethodGet {
			fmt.Fprintf(w, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>휴대폰 연결 · 퇴비 비교실</title><style>body{background:#f8f8ef;color:#193e30;font:1rem/1.65 system-ui,sans-serif;margin:0;padding:9vh 7vw}main{max-width:24rem;margin:auto;background:white;border:1px solid #d9e1d7;border-radius:24px;padding:1.6rem}small{color:#37634d}h1{font-size:1.65rem;margin:.45rem 0}button{width:100%%;padding:.9rem;border:0;border-radius:12px;background:#28583c;color:white;font:700 1rem system-ui}p{margin:0 0 1.4rem}</style><main><small>퇴비 비교실</small><h1>이 휴대폰을 PC와 연결할까요?</h1><p>질문은 같은 Wi-Fi의 PC에서 처리합니다. 연결하려는 PC 화면에서 직접 연 초대인지 확인하세요.</p><form action="%s" method="post"><button>이 휴대폰 연결하기</button></form></main></html>`, html.EscapeString(r.URL.Path))
		}
		return
	}
	if r.Method != http.MethodPost {
		problem(w, 405, "휴대폰 화면의 연결 버튼을 누르세요.")
		return
	}
	if r.Header.Get("Origin") != "http://"+p.host {
		problem(w, 403, "휴대폰 초대 화면에서 연결하세요.")
		return
	}
	if p.pairedFrom != "" {
		problem(w, 409, "이미 연결된 휴대폰이 있습니다. PC에서 연결을 끄고 다시 시작하세요.")
		return
	}
	p.pairedFrom = from
	p.code = "" // The link can never claim a second browser cookie.
	http.SetCookie(w, &http.Cookie{Name: phoneCookie, Value: p.secret, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: int(time.Until(p.until).Seconds())})
	http.Redirect(w, r, "/", http.StatusSeeOther)
}
