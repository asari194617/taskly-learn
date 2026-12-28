package grading

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const sakuraSuccess = `{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"{\"verdict\":\"correct\"}"}}]}`

func TestAmbiguousVerdictsRemainPending(t *testing.T) {
	for _, input := range []string{
		`{"verdict":"incorrect","verdict":"correct"}`,
		`{"verdict":"correct","verdict":"incorrect"}`,
		`{"verdict":"correct","verdict":"correct"}`,
		`{"verdict":"uncertain","v\u0065rdict":"correct"}`,
		`{"verdict":"correct","extra":"incorrect"}`,
		`{"verdict":"correct"} {"verdict":"incorrect"}`,
	} {
		if ok, method, err := verdict(input); ok || method != "" || err != ErrPending {
			t.Errorf("verdict(%q) = %v, %q, %v, want pending", input, ok, method, err)
		}
	}
}

func serveGraders(t *testing.T, g *Grader, primary, fallback http.HandlerFunc) {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/chat/completions", primary)
	mux.HandleFunc("/v1/responses", fallback)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	g.sakura.endpoint = server.URL + "/v1/chat/completions"
	g.openAI.endpoint = server.URL + "/v1/responses"
}

func unexpectedFallback(t *testing.T) http.HandlerFunc {
	t.Helper()
	return func(w http.ResponseWriter, r *http.Request) {
		t.Error("unexpected OpenAI request")
		http.Error(w, "", http.StatusInternalServerError)
	}
}

func TestSakuraRequest(t *testing.T) {
	g := New(" sakura-test ", "openai-test")
	if g.sakura.endpoint != "https://api.ai.sakura.ad.jp/v1/chat/completions" || g.openAI.endpoint != "https://api.openai.com/v1/responses" {
		t.Fatal("unexpected provider endpoints")
	}
	serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer sakura-test" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("invalid Sakura request")
		}
		var req struct {
			Model        string
			Messages     []map[string]string
			MaxTokens    int    `json:"max_tokens"`
			ReasoningEff string `json:"reasoning_effort"`
			Temperature  *float64
			Format       struct {
				Type       string
				JSONSchema struct {
					Strict bool
					Schema struct{ Required []string }
				} `json:"json_schema"`
			} `json:"response_format"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		if req.Model != "gpt-oss-120b" || req.MaxTokens != 256 || req.ReasoningEff != "low" || req.Temperature == nil || *req.Temperature != 0 {
			t.Error("unexpected Sakura inference settings")
		}
		if req.Format.Type != "json_schema" || !req.Format.JSONSchema.Strict || !slices.Equal(req.Format.JSONSchema.Schema.Required, []string{"verdict"}) {
			t.Error("expected a verdict-only schema")
		}
		if len(req.Messages) != 2 || req.Messages[0]["role"] != "system" || req.Messages[0]["content"] != instructions || req.Messages[1]["role"] != "user" {
			t.Error("expected separate grading instructions and untrusted input")
			return
		}
		var input struct {
			Prompt, Answer string
			References     []string
		}
		if err := json.Unmarshal([]byte(req.Messages[1]["content"]), &input); err != nil || input.Prompt != prompt || input.Answer != normalize(candidate) || !slices.Equal(input.References, []string{normalize(model), "The chart shows how temperature changes"}) {
			t.Error("the user data must include the question, answer and both references")
		}
		_, _ = io.WriteString(w, sakuraSuccess)
	}, unexpectedFallback(t))

	if ok, method, err := g.Check(t.Context(), prompt, model, []string{"The chart shows how temperature changes."}, candidate); !ok || method != "ai" || err != nil {
		t.Fatalf("unexpected result %v, %q, %v", ok, method, err)
	}
}

func TestFallbackOnSakuraFailure(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
	}{
		{"rate limit", 429},
		{"timeout status", 408},
		{"server error", 500},
		{"unavailable", 503},
		{"truncated body", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := New("sakura-test", "openai-test")
			var primary, fallback atomic.Int32
			serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
				primary.Add(1)
				if tc.status == http.StatusOK {
					w.Header().Set("Content-Length", "100")
				}
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, "provider error")
			}, func(w http.ResponseWriter, r *http.Request) {
				fallback.Add(1)
				if primary.Load() != 1 || r.Header.Get("Authorization") != "Bearer openai-test" {
					t.Error("the fallback must run once, after Sakura")
				}
				_, _ = io.WriteString(w, success)
			})
			ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate)
			if !ok || method != "ai" || err != nil || primary.Load() != 1 || fallback.Load() != 1 {
				t.Fatalf("unexpected outcome %v, %q, %v; calls = %d, %d", ok, method, err, primary.Load(), fallback.Load())
			}
		})
	}
}

func TestSakuraVerdictOrPermanentFailureDoesNotFallBack(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"incorrect", 200, strings.ReplaceAll(sakuraSuccess, "correct", "incorrect"), nil},
		{"uncertain", 200, strings.ReplaceAll(sakuraSuccess, "correct", "uncertain"), ErrPending},
		{"refusal", 200, strings.ReplaceAll(sakuraSuccess, `"role"`, `"refusal":"refused","role"`), ErrPending},
		{"incomplete", 200, strings.ReplaceAll(sakuraSuccess, "stop", "length"), ErrPending},
		{"invalid verdict JSON", 200, strings.ReplaceAll(sakuraSuccess, "verdict", "wrong"), ErrPending},
		{"duplicate verdict", 200, strings.Replace(sakuraSuccess, "correct", `incorrect\",\"verdict\":\"correct`, 1), ErrPending},
		{"malformed envelope", 200, "not JSON", ErrPending},
		{"one byte over limit", 200, sakuraSuccess + strings.Repeat(" ", (64<<10)+1-len(sakuraSuccess)), ErrPending},
		{"redirect", 307, "", ErrPending},
		{"bad request", 400, "", ErrPending},
		{"unauthorized", 401, "", ErrPending},
		{"payment required", 402, "", ErrPending},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := New("sakura-test", "openai-test")
			serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}, unexpectedFallback(t))
			ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate)
			if ok || err != tc.want || (err == nil) != (method == "ai") {
				t.Fatalf("unexpected outcome %v, %q, %v", ok, method, err)
			}
		})
	}
}

func TestProviderResponseAtSizeLimit(t *testing.T) {
	const responseLimit = 64 << 10
	for _, provider := range []string{"Sakura", "OpenAI"} {
		t.Run(provider, func(t *testing.T) {
			g := New("sakura-test", "openai-test")
			atLimit := func(body string) http.HandlerFunc {
				return func(w http.ResponseWriter, r *http.Request) {
					_, _ = io.WriteString(w, body+strings.Repeat(" ", responseLimit-len(body)))
				}
			}
			primary, fallback := atLimit(sakuraSuccess), unexpectedFallback(t)
			if provider == "OpenAI" {
				primary = func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(http.StatusServiceUnavailable)
				}
				fallback = atLimit(success)
			}
			serveGraders(t, g, primary, fallback)
			if ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate); !ok || method != "ai" || err != nil {
				t.Fatalf("grade at %d bytes = %v, %q, %v", responseLimit, ok, method, err)
			}
		})
	}
}

func TestSakuraTimeoutLeavesTimeForOpenAI(t *testing.T) {
	g := New("sakura-test", "openai-test")
	g.client.Timeout = 500 * time.Millisecond
	serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		<-r.Context().Done()
	}, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, success)
	})
	if ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate); !ok || method != "ai" || err != nil {
		t.Fatalf("unexpected result %v, %q, %v", ok, method, err)
	}
}

func TestGradingBudgetAndConfiguration(t *testing.T) {
	for _, tc := range []struct {
		name   string
		g      *Grader
		starts int
		status int
		want   error
	}{
		{"missing primary", New("", "openai-test"), 0, 503, ErrPending},
		{"missing fallback on provider limit", New("sakura-test", ""), 0, 429, ErrRateLimited},
		{"missing fallback on outage", New("sakura-test", ""), 0, 503, ErrPending},
		{"one remaining start", New("sakura-test", "openai-test"), 29, 503, ErrRateLimited},
		{"no remaining starts", New("sakura-test", "openai-test"), 30, 503, ErrRateLimited},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for range tc.starts {
				if !tc.g.acquire(time.Now()) {
					t.Fatal("expected a remaining start")
				}
				tc.g.release()
			}
			var primary atomic.Int32
			serveGraders(t, tc.g, func(w http.ResponseWriter, r *http.Request) {
				primary.Add(1)
				w.WriteHeader(tc.status)
			}, unexpectedFallback(t))
			if _, _, err := tc.g.Check(t.Context(), prompt, model, nil, candidate); err != tc.want {
				t.Errorf("expected %v, got %v", tc.want, err)
			}
			if n := primary.Load(); n != 0 && (tc.starts == 30 || tc.g.sakura.key == "") {
				t.Error("primary was called without a budget or key")
			}
		})
	}
}

func TestCanceledRequestDoesNotFallBack(t *testing.T) {
	g := New("sakura-test", "openai-test")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		cancel()
		<-r.Context().Done()
	}, unexpectedFallback(t))
	if _, _, err := g.Check(ctx, prompt, model, nil, candidate); err != ErrPending {
		t.Fatalf("expected a canceled request to remain pending, got %v", err)
	}
}
