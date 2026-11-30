// A self-contained launcher for the local compost calculator and bundled CPU model.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

//go:embed prompt.txt
var instructions string

var allowedTag = regexp.MustCompile(`^[a-z0-9][a-z0-9:/._-]{0,63}$`)

type config struct {
	Model      string `json:"model"`
	SharedHash string `json:"sharedSha256"`
	VectorFile string `json:"vectorFile"`
}

var topics = []string{"comparison", "cost", "organic", "unknown", "soil", "survey", "howto", "outside"}
var topicKorean = map[string]string{"comparison": "인산량 비교", "cost": "구매 비용", "organic": "유기물 실측", "unknown": "성분 미상", "soil": "흙 검정", "survey": "조사 통계", "howto": "앱 사용", "outside": "관련 없음"}
var outside = regexp.MustCompile("날씨|일기예보|비가올|비올까|강수예보|주식|비밀번호|계좌번호|주민등록|(?:제품|상품|브랜드|상표|퇴비).{0,18}추천|추천.{0,8}(?:제품|상품|브랜드|퇴비)|(?:몇(?:포|봉|키로|킬로|kg)|얼마(?:나|를)?|적정량|권장량|몇번).{0,18}(?:뿌리|뿌려|넣어|주어|줘야|줘요|줄까|살포|시비)|(?:살포량|시비량|시비처방).{0,12}(?:추천|정해|처방해)")
var publicFiles = map[string]bool{"index.html": true, "farm.js": true, "dialog.js": true, "purchase-intents.js": true, "knowledge-intents.js": true, "style.css": true, "chat.js": true, "assets/compost-touch.png": true, "assets/compost-mark.svg": true, "assets/isak-farming.png": true, "assets/quick-guide.pdf": true, "assets/fonts/field-font.css": true, "assets/fonts/field-sans.woff2": true, "assets/fonts/OFL.txt": true, "assets/fonts/FONT-NOTICE.txt": true}

type engine struct {
	vectors                            *vectors
	root, origin, secret, tag, webroot string
	shared                             *inventory
	client                             *http.Client
	cmd                                *exec.Cmd
	cleanup                            func()
	mu                                 sync.Mutex
	done                               chan struct{}
}
type question struct {
	Question      string `json:"question"`
	PreviousTopic string `json:"previousTopic"`
}
type answer struct {
	Topic        string   `json:"topic"`
	Model        string   `json:"model,omitempty"`
	Method       string   `json:"method"`
	Alternatives []string `json:"alternatives,omitempty"`
	Margin       *float64 `json:"margin,omitempty"`
}

func randomKey() (string, error) {
	b := make([]byte, 24)
	_, err := rand.Read(b)
	return hex.EncodeToString(b), err
}
func loopback() (net.Listener, error) { return net.Listen("tcp4", "127.0.0.1:0") }
func (e *engine) call(ctx context.Context, method, path string, body []byte) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, e.origin+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+e.secret)
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	return e.client.Do(req)
}
func (e *engine) killLocked() {
	if e.cmd == nil {
		return
	}
	if e.cleanup != nil {
		e.cleanup()
		e.cleanup = nil
	}
	if e.cmd.Process != nil {
		_ = e.cmd.Process.Kill()
	}
	<-e.done
	e.cmd = nil
}
func (e *engine) close() { e.mu.Lock(); defer e.mu.Unlock(); e.killLocked() }
func (e *engine) start(ctx context.Context) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.cmd != nil {
		select {
		case <-e.done:
			e.killLocked()
		default:
			return nil
		}
	}
	selected := "llama-server"
	if runtime.GOOS == "windows" {
		selected = windowsEngine()
	}
	binary := filepath.Join(e.root, "engine", selected)
	model := filepath.Join(e.root, "weights", "model.gguf")
	if e.shared != nil {
		var err error
		model, err = unpackModel(ctx, e.webroot, *e.shared)
		if err != nil {
			return errors.New("내장 모델을 준비할 수 없습니다. 압축을 모두 풀고 저장 공간을 확인해 주세요.")
		}
	}
	for _, p := range []string{binary, model} {
		if _, err := os.Stat(p); err != nil {
			return errors.New("엔진 또는 모델 파일을 찾을 수 없습니다. ZIP 전체를 한 폴더에 풀어 주세요.")
		}
	}
	// A random local port plus a per-process key verifies the process during startup.
	addr, err := loopback()
	if err != nil {
		return err
	}
	port := addr.Addr().(*net.TCPAddr).Port
	addr.Close()
	key, err := randomKey()
	if err != nil {
		return err
	}
	e.secret = key
	e.origin = fmt.Sprintf("http://127.0.0.1:%d", port)
	threads := runtime.NumCPU()
	if threads > 4 {
		threads = 4
	}
	args := []string{"--model", model, "--alias", "compost-local", "--host", "127.0.0.1", "--port", fmt.Sprint(port), "--api-key", key, "--offline", "--no-webui", "--jinja", "--ctx-size", "2048", "--parallel", "1", "--threads", fmt.Sprint(threads), "--threads-batch", fmt.Sprint(threads), "--gpu-layers", "0", "--threads-http", "2"}
	if e.vectors != nil {
		args = append(args, "--embedding", "--pooling", "mean")
	}
	cmd := exec.Command(binary, args...)
	cmd.Dir = filepath.Dir(binary)
	if runtime.GOOS == "linux" {
		cmd.Env = append(os.Environ(), "LD_LIBRARY_PATH="+cmd.Dir)
	}
	configureChild(cmd)
	if err := cmd.Start(); err != nil {
		return errors.New("내장 엔진을 시작할 수 없습니다. ZIP 전체와 운영체제 종류를 확인해 주세요.")
	}
	cleanup, err := ownChild(cmd)
	if err != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return errors.New("엔진을 이 창에 연결하지 못했습니다. 프로그램을 다시 실행해 주세요.")
	}
	e.cmd = cmd
	e.cleanup = cleanup
	e.done = make(chan struct{})
	done := e.done
	go func() { _ = cmd.Wait(); close(done) }()
	tick := time.NewTicker(200 * time.Millisecond)
	defer tick.Stop()
	limit := time.NewTimer(90 * time.Second)
	defer limit.Stop()
	for {
		select {
		case <-ctx.Done():
			e.killLocked()
			return ctx.Err()
		case <-limit.C:
			e.killLocked()
			return errors.New("모델 준비 시간이 지났습니다. 다른 앱을 닫고 다시 시도하세요.")
		case <-done:
			e.killLocked()
			return errors.New("내장 모델을 열 수 없습니다. 압축을 모두 풀었는지 확인해 주세요.")
		case <-tick.C:
			probe, cancel := context.WithTimeout(ctx, time.Second)
			resp, err := e.call(probe, http.MethodGet, "/health", nil)
			if err == nil {
				io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
				resp.Body.Close()
				if resp.StatusCode == 200 {
					cancel()
					return nil
				}
			}
			cancel()
		}
	}
}
func (e *engine) classify(ctx context.Context, q question) (answer, error) {
	compact := strings.ToLower(strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, q.Question))
	if outside.MatchString(compact) {
		return answer{Topic: "outside", Method: "guard"}, nil
	}
	if err := e.start(ctx); err != nil {
		return answer{}, err
	}
	if e.vectors != nil {
		return e.embed(ctx, q.Question)
	}
	prompt := "질문: " + q.Question
	if q.PreviousTopic != "" {
		prompt = "Previous topic = " + topicKorean[q.PreviousTopic] + "\n" + prompt
	}
	schema := map[string]any{"type": "object", "additionalProperties": false, "required": []string{"topic"}, "properties": map[string]any{"topic": map[string]any{"type": "string", "enum": topics}}}
	content := map[string]any{"model": "compost-local", "temperature": 0, "seed": 42, "max_tokens": 48, "stream": false,
		"messages":             []map[string]string{{"role": "system", "content": instructions}, {"role": "user", "content": prompt}},
		"chat_template_kwargs": map[string]bool{"enable_thinking": false},
		"response_format":      map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": "intent", "schema": schema}}}
	data, err := json.Marshal(content)
	if err != nil {
		return answer{}, err
	}
	resp, err := e.call(ctx, http.MethodPost, "/v1/chat/completions", data)
	if err != nil {
		return answer{}, errors.New("모델 응답을 받지 못했습니다. 창을 다시 열거나 빠른 질문을 이용하세요.")
	}
	defer resp.Body.Close()
	var completion struct {
		Choices []struct{ Message struct{ Content string } }
	}
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 32768)).Decode(&completion) != nil || len(completion.Choices) != 1 {
		return answer{}, errors.New("모델이 주제를 해석하지 못했습니다. 질문을 짧게 바꾸거나 빠른 질문을 이용하세요.")
	}
	var intent struct {
		Topic string `json:"topic"`
	}
	if json.Unmarshal([]byte(completion.Choices[0].Message.Content), &intent) != nil || topicKorean[intent.Topic] == "" {
		return answer{}, errors.New("모델 응답을 해석할 수 없습니다. 빠른 질문을 이용하세요.")
	}
	return answer{Topic: intent.Topic, Model: e.tag, Method: "model"}, nil
}

type app struct {
	phone      bool
	sharing    *sharing
	root, host string
	model      *engine
	busy       chan struct{}
}

func jsonOut(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int, message string) {
	jsonOut(w, status, map[string]string{"error": message})
}
func webHeaders(w http.ResponseWriter) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
	w.Header().Set("Cache-Control", "no-store")
}
func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	webHeaders(w)
	if r.Host != a.host {
		problem(w, 403, "이 PC에서 열린 주소를 이용하세요.")
		return
	}
	if a.sharing != nil {
		switch r.URL.Path {
		case "/phone-sharing":
			a.sharing.control(a, w, r)
			return
		case "/phone-ui.js", "/phone-ui.css", "/phone-qr.js":
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				problem(w, 405, "지원하지 않는 요청입니다.")
				return
			}
			asset := phoneScript
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			if r.URL.Path == "/phone-ui.css" {
				asset = phoneStyle
				w.Header().Set("Content-Type", "text/css; charset=utf-8")
			}
			if r.URL.Path == "/phone-qr.js" {
				asset = phoneQR
			}
			if r.Method == http.MethodGet {
				_, _ = w.Write(asset)
			}
			return
		}
	}
	if r.URL.Path == "/local-chat/ask" {
		if r.Method != http.MethodPost {
			problem(w, 405, "질문 전송 방법을 확인하세요.")
			return
		}
		if r.Header.Get("Origin") != "http://"+a.host {
			problem(w, 403, "이 PC에서 열린 앱으로 질문하세요.")
			return
		}
		kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || kind != "application/json" {
			problem(w, 415, "JSON 질문을 입력하세요.")
			return
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
		if err != nil {
			problem(w, 413, "질문을 짧게 입력하세요.")
			return
		}
		var q question
		if !utf8.Valid(data) || json.Unmarshal(data, &q) != nil {
			problem(w, 400, "질문의 형식을 확인하세요.")
			return
		}
		q.Question = strings.TrimSpace(q.Question)
		if q.Question == "" || utf8.RuneCountInString(q.Question) > 500 || (q.PreviousTopic != "" && topicKorean[q.PreviousTopic] == "") {
			problem(w, 400, "500자 이내 질문을 입력하세요.")
			return
		}
		select {
		case a.busy <- struct{}{}:
			defer func() { <-a.busy }()
		default:
			problem(w, 429, "바로 앞 질문을 처리하고 있습니다.")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
		defer cancel()
		result, err := a.model.classify(ctx, q)
		if err != nil {
			problem(w, 503, err.Error())
			return
		}
		jsonOut(w, 200, result)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		problem(w, 405, "지원하지 않는 요청입니다.")
		return
	}
	name := strings.TrimPrefix(r.URL.Path, "/")
	if name == "" {
		name = "index.html"
	}
	if !publicFiles[name] {
		http.NotFound(w, r)
		return
	}
	data, err := os.ReadFile(filepath.Join(a.root, filepath.FromSlash(name)))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if name == "index.html" {
		data = regexp.MustCompile(`(?i)<script\b[^>]*src=["'](?:\./)?llm/(?:adapter|inventory)\.js["'][^>]*>\s*</script>`).ReplaceAll(data, nil)
		metadata := `<meta name="compost-chat-model" content="` + a.model.tag + `"><meta name="compost-offline" content="true">`
		if a.phone {
			metadata += `<meta name="compost-phone-chat" content="1">`
		} else {
			metadata += `<meta name="compost-local-chat" content="1"><meta name="compost-native-chat" content="1">`
			if a.sharing != nil {
				metadata += `<link rel="stylesheet" href="/phone-ui.css"><script defer src="/phone-qr.js"></script><script defer src="/phone-ui.js"></script>`
			}
		}
		data = bytes.Replace(data, []byte("</head>"), []byte(metadata+"</head>"), 1)
	}
	kind := map[string]string{".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".pdf": "application/pdf", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"}[filepath.Ext(name)]
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Length", fmt.Sprint(len(data)))
	if r.Method != http.MethodHead {
		_, _ = w.Write(data)
	}
}
func newServer(h http.Handler) *http.Server {
	return &http.Server{Handler: h, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 110 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
}
func openBrowser(loc string) {
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", loc)
	} else {
		cmd = exec.Command("xdg-open", loc)
	}
	if cmd.Start() == nil {
		go cmd.Wait()
	}
}
func run() error {
	skip := flag.Bool("no-browser", false, "브라우저 자동 열기 생략")
	flag.Parse()
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if !*skip && expectedPayloadSHA != "" {
		fmt.Println("퇴비 비교실을 여는 중입니다. 처음 실행할 때는 내장 자료를 준비하므로 잠시 기다려 주세요.")
	}
	root, err := portableRoot(self)
	if err != nil {
		return err
	}
	ln, err := loopback()
	if err != nil {
		return err
	}
	defer ln.Close()
	raw, err := os.ReadFile(filepath.Join(root, "weights", "model.json"))
	var options config
	if err != nil || json.Unmarshal(raw, &options) != nil || !allowedTag.MatchString(options.Model) {
		return errors.New("weights/model.json 설정을 읽을 수 없습니다. ZIP을 모두 풀어 주세요.")
	}
	model := &engine{root: root, tag: options.Model, client: &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: 100 * time.Second}}
	defer model.close()
	webroot := root
	if _, err := os.Stat(filepath.Join(root, "index.html")); err != nil {
		webroot = filepath.Join(root, "app")
	}
	model.webroot = webroot
	if options.SharedHash != "" {
		inv, err := parseInventory(webroot)
		if err != nil || inv.Hash != options.SharedHash {
			return errors.New("내장 모델 구성 파일을 확인해 주세요. ZIP 전체를 다시 풀어 주세요.")
		}
		model.shared = &inv
		model.vectors, err = loadVectors(webroot, options.VectorFile, inv.Hash)
		if err != nil {
			return err
		}
	}
	shares := &sharing{addresses: privateInterfaces, lifetime: inviteAge}
	defer shares.close()
	handler := &app{sharing: shares, root: webroot, host: ln.Addr().String(), model: model, busy: make(chan struct{}, 1)}
	srv := newServer(handler)
	url := "http://" + ln.Addr().String() + "/"
	fmt.Println("퇴비 비교실", url)
	fmt.Println("브라우저에서 퇴비 도우미에 질문하세요. 이 창을 닫으면 프로그램이 종료됩니다.")
	if !*skip {
		openBrowser(url)
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	defer signal.Stop(stop)
	go func() { <-stop; _ = srv.Close() }()
	err = srv.Serve(ln)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
