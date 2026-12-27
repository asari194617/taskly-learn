package grading

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"unicode/utf8"
)

const (
	ayaPath     = "/v2/chat"
	qwenPath    = "/v1/openai/chat/completions"
	openAIPath  = "/v1/responses"
	ayaSuccess  = `{"finish_reason":"COMPLETE","message":{"role":"assistant","content":[{"type":"text","text":"{\"verdict\":\"correct\"}"}]}}`
	qwenSuccess = `{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"{\"verdict\":\"correct\"}"}}]}`
	short       = "This chart shows temperature."
)

func routerMock(t *testing.T, g *Grader, handler http.HandlerFunc) {
	t.Helper()
	s := httptest.NewServer(handler)
	t.Cleanup(s.Close)
	g.openAI.endpoint = s.URL + openAIPath
	g.cohere.endpoint = s.URL + ayaPath
	g.deepInfra.endpoint = s.URL + qwenPath
}

func TestProviderSelection(t *testing.T) {
	// Count Unicode code points after whitespace and final period normalization.
	size := func(n int) string {
		const prefix = "The chart illustrates Δ "
		return "  " + strings.ReplaceAll(prefix, " ", "   ") + strings.Repeat("x", n-utf8.RuneCountInString(prefix)) + ".\t"
	}
	for _, tc := range []struct {
		name, question, ref, answer, path string
	}{
		{"below", prompt, model, size(39), ayaPath},
		{"inclusive", prompt, model, size(40), ayaPath},
		{"above", prompt, model, size(41), qwenPath},
		{"standard", prompt, model, size(99), qwenPath},
		{"standard limit", prompt, model, size(100), qwenPath},
		{"long", prompt, model, size(101), openAIPath},
		{"vocabulary", "速度", "Speed", "Velocity", ayaPath},
		{"paraphrase", prompt, model, short, ayaPath},
		{"passive", prompt, model, "The chart is displayed.", qwenPath},
		{"modal", prompt, model, "The chart might show temperature.", qwenPath},
		{"changed structure", "圧力を測る。", "Pressure is measured.", "We measure pressure.", qwenPath},
		{"negation", prompt, model, "The chart never shows temperature.", openAIPath},
		{"contraction", prompt, model, "This chart doesn’t show heat.", openAIPath},
		{"quantity", prompt, model, "The chart displays 2 temperatures.", openAIPath},
		{"words", prompt, model, "The chart displays five readings.", openAIPath},
		{"unit", prompt, model, "The chart uses millivolts.", openAIPath},
		{"symbol", prompt, model, "The chart uses kPa.", openAIPath},
		{"clauses", prompt, model, "The chart rises while it cools.", openAIPath},
		{"prompt risk", "変化を示さない。", model, short, openAIPath},
		{"reference risk", prompt, "The graph shows 12 readings.", short, openAIPath},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter(" o ", " c ", " d ")
			if g.cohere.endpoint != "https://api.cohere.com"+ayaPath || g.deepInfra.endpoint != "https://api.deepinfra.com"+qwenPath || g.openAI.endpoint != "https://api.openai.com"+openAIPath {
				t.Fatal("unexpected provider endpoint")
			}
			var calls atomic.Int32
			routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.Method != "POST" || r.URL.RequestURI() != tc.path || r.Header.Get("Content-Type") != "application/json" {
					t.Errorf("expected POST to %s, got %s", tc.path, r.URL.Path)
				}
				key := map[string]string{openAIPath: "o", ayaPath: "c", qwenPath: "d"}[tc.path]
				if r.Header.Get("Authorization") != "Bearer "+key {
					t.Error("incorrect provider credential")
				}
				if tc.path != openAIPath {
					checkChatPayload(t, r, normalize(tc.answer))
				}
				_, _ = io.WriteString(w, map[string]string{openAIPath: success, ayaPath: ayaSuccess, qwenPath: qwenSuccess}[tc.path])
			})
			ok, method, err := g.Check(t.Context(), tc.question, tc.ref, nil, tc.answer)
			if !ok || method != "ai" || err != nil || calls.Load() != 1 {
				t.Fatalf("unexpected result (%v, %q, %v), calls %d", ok, method, err, calls.Load())
			}
		})
	}
}

func TestProviderFallback(t *testing.T) {
	for _, tc := range []struct{ name, openAI, cohere, deepInfra, answer, key string }{
		{"prefer GPT", "o", " ", "d", short, "o"},
		{"upgrade to Qwen", "", "", "d", short, "d"},
		{"no Qwen", "o", "c", "", candidate, "o"},
		{"no downgrade to Aya", "", "c", "", candidate, ""},
		{"no downgrade from GPT", "", "c", "d", "The graph shows 3 changes", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter(tc.openAI, tc.cohere, tc.deepInfra)
			if g.selectProvider(prompt, []string{model}, tc.answer).key != tc.key {
				t.Fatal("unexpected fallback")
			}
			if tc.key == "" {
				routerMock(t, g, func(http.ResponseWriter, *http.Request) { t.Error("unexpected provider downgrade") })
				if _, _, err := g.Check(t.Context(), prompt, model, nil, tc.answer); err != ErrPending {
					t.Fatal(err)
				}
			}
		})
	}
}

func checkChatPayload(t *testing.T, r *http.Request, answer string) {
	t.Helper()
	var req struct {
		Model     string
		Messages  []struct{ Role, Content string }
		MaxTokens int                   `json:"max_tokens"`
		Effort    string                `json:"reasoning_effort"`
		Template  map[string]bool       `json:"chat_template_kwargs"`
		Format    struct{ Type string } `json:"response_format"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		t.Error(err)
		return
	}
	if req.MaxTokens != 80 || len(req.Messages) != 2 || req.Messages[0].Role != "system" || req.Messages[0].Content != instructions || req.Messages[1].Role != "user" {
		t.Error("unexpected budget or message roles")
		return
	}
	var data struct {
		Prompt, Answer string
		References     []string
	}
	if json.Unmarshal([]byte(req.Messages[1].Content), &data) != nil || data.Prompt == "" || data.Answer != answer || len(data.References) != 1 {
		t.Error("invalid input")
	}
	if r.URL.Path == ayaPath {
		if req.Model != "tiny-aya-global" {
			t.Error("unexpected Aya model")
		}
	} else if thinking, exists := req.Template["enable_thinking"]; !exists || thinking || req.Effort != "none" || req.Model != "Qwen/Qwen3-30B-A3B" || req.Format.Type != "json_schema" {
		t.Error("unexpected Qwen model or config")
	}
}

func TestNoProviderRetry(t *testing.T) {
	for _, tc := range []struct {
		name, answer string
		status       int
		body         string
		want         error
	}{
		{"incorrect", short, 200, strings.Replace(ayaSuccess, "correct", "incorrect", 1), nil},
		{"uncertain", short, 200, strings.Replace(ayaSuccess, "correct", "uncertain", 1), ErrPending},
		{"truncated", short, 200, strings.Replace(ayaSuccess, "COMPLETE", "MAX_TOKENS", 1), ErrPending},
		{"empty", short, 200, `{"finish_reason":"COMPLETE","message":{"role":"assistant","content":[]}}`, ErrPending},
		{"malformed", short, 200, "{}", ErrPending},
		{"unknown verdict", candidate, 200, strings.Replace(qwenSuccess, "correct", "other", 1), ErrPending},
		{"refused", candidate, 200, strings.Replace(qwenSuccess, "stop", "content_filter", 1), ErrPending},
		{"wrong role", candidate, 200, strings.Replace(qwenSuccess, "assistant", "user", 1), ErrPending},
		{"missing", candidate, 200, `{"choices":[]}`, ErrPending},
		{"broken", candidate, 200, "{", ErrPending},
		{"no access", short, 404, "not available", ErrPending},
		{"Cohere payment", short, 402, "no balance", ErrPending},
		{"DeepInfra ambiguous failure", candidate, 503, "payment required", ErrPending},
		{"DeepInfra unauthorized", candidate, 401, "unauthorized", ErrPending},
		{"quota", candidate, 429, "over limit", ErrRateLimited},
		{"offline", short, 503, "offline", ErrPending},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter("o", "c", "d")
			var calls atomic.Int32
			routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if tc.answer == short && r.URL.Path != ayaPath || tc.answer == candidate && r.URL.Path != qwenPath {
					t.Error("unexpected provider")
				}
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})
			ok, method, err := g.Check(t.Context(), prompt, model, nil, tc.answer)
			if ok || err != tc.want || (err == nil) != (method == "ai") || calls.Load() != 1 {
				t.Fatalf("unexpected result (%v, %q, %v), calls %d", ok, method, err, calls.Load())
			}
		})
	}
}

func TestSharedBudget(t *testing.T) {
	g := NewRouter("o", "c", "d")
	var calls atomic.Int32
	routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != openAIPath {
			t.Error("sent a failed OpenAI request to another provider")
		}
		w.WriteHeader(503)
	})
	for range 30 {
		if _, _, err := g.Check(t.Context(), prompt, model, nil, "The chart shows 3 data points."); err != ErrPending {
			t.Fatal(err)
		}
	}
	for _, answer := range []string{candidate, short} {
		if _, _, err := g.Check(t.Context(), prompt, model, nil, answer); err != ErrRateLimited || calls.Load() != 30 {
			t.Fatalf("expected a global limit, got %v after %d calls", err, calls.Load())
		}
	}
}
