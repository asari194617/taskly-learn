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
	geminiPath    = "/v1beta/models/gemini-2.5-flash-lite:generateContent"
	openAIPath    = "/v1/responses"
	geminiSuccess = `{"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[{"text":"{\"verdict\":\"correct\"}"}]}}]}`
)

func routerMock(t *testing.T, g *Grader, handler http.HandlerFunc) {
	t.Helper()
	s := httptest.NewServer(handler)
	t.Cleanup(s.Close)
	g.openAI.endpoint = s.URL + openAIPath
	g.gemini.endpoint = s.URL + geminiPath
}

func TestProviderSelection(t *testing.T) {
	const prefix = "The chart shows the temperature in °C at "
	// A multibyte character, repeated whitespace and final punctuation should
	// count as one code point, one space and zero code points respectively.
	boundary := prefix + strings.Repeat("x", 80-utf8.RuneCountInString(prefix))
	normalized := "\t" + strings.ReplaceAll(boundary, " ", "   ") + ". \n"
	for _, tc := range []struct {
		name, openAI, gemini string
		threshold            int
		answer, path         string
	}{
		{"below", "o", "g", 80, boundary[:len(boundary)-1], geminiPath},
		{"inclusive", "o", "g", 80, normalized, geminiPath},
		{"above", "o", "g", 80, boundary + "x", openAIPath},
		{"default", "o", "g", 0, normalized, geminiPath},
		{"invalid threshold", "o", "g", -1, boundary + "x", openAIPath},
		{"custom", "o", "g", 79, boundary, openAIPath},
		{"openai only", " o ", "\n", 80, candidate, openAIPath},
		{"gemini only", " ", " g ", 1, boundary, geminiPath},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter(tc.openAI, tc.gemini, tc.threshold)
			if g.gemini.endpoint != "https://generativelanguage.googleapis.com"+geminiPath || g.openAI.endpoint != "https://api.openai.com"+openAIPath {
				t.Fatal("unexpected provider endpoint")
			}
			var calls atomic.Int32
			routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.Method != "POST" || r.URL.RequestURI() != tc.path || r.Header.Get("Content-Type") != "application/json" {
					t.Error("unexpected provider or request format")
				}
				auth := r.Header.Get("Authorization")
				key := r.Header.Get("x-goog-api-key")
				if tc.path == openAIPath {
					if auth != "Bearer o" || key != "" {
						t.Error("incorrect credentials sent to OpenAI")
					}
					_, _ = io.WriteString(w, success)
					return
				}
				if key != "g" || auth != "" {
					t.Error("incorrect credentials sent to Gemini")
				}
				checkGeminiPayload(t, r, normalize(tc.answer))
				_, _ = io.WriteString(w, geminiSuccess)
			})
			ok, method, err := g.Check(t.Context(), prompt, model, nil, tc.answer)
			if !ok || method != "ai" || err != nil || calls.Load() != 1 {
				t.Fatalf("unexpected result (%v, %q, %v), calls %d", ok, method, err, calls.Load())
			}
		})
	}
}

func checkGeminiPayload(t *testing.T, r *http.Request, answer string) {
	t.Helper()
	type content struct {
		Role  string
		Parts []struct{ Text string }
	}
	var req struct {
		SystemInstruction content
		Contents          []content
		GenerationConfig  struct {
			MaxOutputTokens, CandidateCount int
			ResponseMimeType                string
			ResponseJsonSchema              struct{ Required []string }
		}
	}
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(&req); err != nil {
		t.Error(err)
		return
	}
	if len(req.SystemInstruction.Parts) != 1 || req.SystemInstruction.Parts[0].Text != instructions ||
		len(req.Contents) != 1 || req.Contents[0].Role != "user" || len(req.Contents[0].Parts) != 1 {
		t.Error("instructions and user data must be separate")
		return
	}
	var data struct {
		Prompt, Answer string
		References     []string
	}
	if json.Unmarshal([]byte(req.Contents[0].Parts[0].Text), &data) != nil || data.Prompt != prompt || data.Answer != answer || len(data.References) != 1 || data.References[0] != normalize(model) {
		t.Error("invalid Gemini input")
	}
	cfg := req.GenerationConfig
	required := cfg.ResponseJsonSchema.Required
	if cfg.MaxOutputTokens != 80 || cfg.CandidateCount != 1 || cfg.ResponseMimeType != "application/json" || len(required) != 1 || required[0] != "verdict" {
		t.Error("unexpected output format or budget")
	}
}

func TestNoProviderRetry(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"incorrect", 200, strings.Replace(geminiSuccess, "correct", "incorrect", 1), nil},
		{"uncertain", 200, strings.Replace(geminiSuccess, "correct", "uncertain", 1), ErrPending},
		{"blocked", 200, strings.Replace(geminiSuccess, "STOP", "SAFETY", 1), ErrPending},
		{"prompt blocked", 200, `{"promptFeedback":{"blockReason":"SAFETY"},"candidates":[]}`, ErrPending},
		{"truncated", 200, strings.Replace(geminiSuccess, "STOP", "MAX_TOKENS", 1), ErrPending},
		{"wrong role", 200, strings.Replace(geminiSuccess, "model", "user", 1), ErrPending},
		{"thought", 200, strings.Replace(geminiSuccess, `"text":`, `"thought":true,"text":`, 1), ErrPending},
		{"empty", 200, `{"candidates":[]}`, ErrPending},
		{"broken", 200, "{", ErrPending},
		{"no access", 404, "not available", ErrPending},
		{"quota", 429, "over limit", ErrRateLimited},
		{"offline", 503, "offline", ErrPending},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter("o", "g", 80)
			var calls atomic.Int32
			routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.URL.Path != geminiPath {
					t.Error("sent a short answer to the other provider")
				}
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})
			ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate)
			if ok || err != tc.want || (err == nil) != (method == "ai") || calls.Load() != 1 {
				t.Fatalf("unexpected result (%v, %q, %v), calls %d", ok, method, err, calls.Load())
			}
		})
	}
}

func TestSharedBudget(t *testing.T) {
	g := NewRouter("o", "g", 1)
	var calls atomic.Int32
	routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != openAIPath {
			t.Error("sent a failed OpenAI request to Gemini")
		}
		w.WriteHeader(503)
	})
	for range 30 {
		if _, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != ErrPending {
			t.Fatal(err)
		}
	}
	g.geminiMaxChars = 80
	if _, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != ErrRateLimited || calls.Load() != 30 {
		t.Fatalf("expected a global limit, got %v after %d calls", err, calls.Load())
	}
}
