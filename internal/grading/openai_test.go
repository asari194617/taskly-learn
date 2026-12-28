package grading

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

const (
	prompt    = "グラフは温度の変化を示している。"
	model     = "The graph shows temperature changes."
	candidate = "The chart illustrates changes in temperature."
	message   = `{"type":"message","role":"assistant","content":[{"type":"output_text","text":"{\"verdict\":\"correct\"}"}]}`
	success   = `{"status":"completed","output":[{"type":"reasoning"},` + message + `]}`
)

func testGrader(t *testing.T, handler http.HandlerFunc) *Grader {
	t.Helper()
	g := New("sakura-test", "test")
	serveGraders(t, g, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}, handler)
	return g
}

func TestResponsesRequest(t *testing.T) {
	g := testGrader(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/responses" || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer test" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("invalid OpenAI request")
		}
		var req struct {
			Model, Instructions, Input string
			ServiceTier                string `json:"service_tier"`
			Store                      *bool
			MaxTokens                  int `json:"max_output_tokens"`
			Text                       struct {
				Format struct {
					Type   string
					Strict bool
					Schema struct{ Required []string }
				}
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		var input struct {
			Prompt, Answer string
			References     []string
		}
		if req.Model != "gpt-6-luna" || req.ServiceTier != "fast" || req.Store == nil || *req.Store || req.MaxTokens != 80 || req.Instructions != instructions {
			t.Error("invalid model, instructions or retention policy")
		}
		if json.Unmarshal([]byte(req.Input), &input) != nil || input.Prompt != prompt || input.Answer != normalize(candidate) || len(input.References) != 2 || input.References[0] != normalize(model) {
			t.Error("expected question, answer and both references in user data")
		}
		if f := req.Text.Format; !f.Strict || f.Type != "json_schema" || len(f.Schema.Required) != 1 || f.Schema.Required[0] != "verdict" {
			t.Error("expected structured output")
		}
		_, _ = io.WriteString(w, success)
	})
	ok, method, err := g.Check(t.Context(), prompt, model, []string{"The graph shows how temperature changes."}, candidate)
	if !ok || method != "ai" || err != nil {
		t.Fatalf("unexpected result %v, %q, %v", ok, method, err)
	}
}

func TestTranslationGrading(t *testing.T) {
	const source = "英文を日本語に訳してください。\nThe motor is running."
	const japanese = "モーターが動いている。"
	const alternative = "モータが動作している。"
	const paraphrase = "電動機が運転中だ。"
	for _, tc := range []struct {
		answer, method string
		err            error
	}{
		{"  モーターが動いている　", "exact", nil},
		{alternative, "alternative", nil},
		{"The engine is running.", "reject", nil},
		{paraphrase, "", ErrPending},
	} {
		ok, method, err := New("", "").CheckTranslation(t.Context(), source, japanese, []string{alternative}, tc.answer)
		if method != tc.method || err != tc.err || ok != (method == "exact" || method == "alternative") {
			t.Errorf("%q: got %v, %q, %v", tc.answer, ok, method, err)
		}
	}

	g := testGrader(t, func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Input string }
		var input struct {
			Prompt, Answer string
			Language       string `json:"answer_language"`
		}
		if json.NewDecoder(r.Body).Decode(&req) != nil || json.Unmarshal([]byte(req.Input), &input) != nil ||
			input.Prompt != source || input.Answer != normalizeJapanese(paraphrase) || input.Language != "Japanese" {
			t.Error("expected a Japanese translation grading request with the source text")
		}
		_, _ = io.WriteString(w, success)
	})
	if ok, method, err := g.CheckTranslation(t.Context(), source, japanese, nil, paraphrase); !ok || method != "ai" || err != nil {
		t.Fatalf("AI translation: got %v, %q, %v", ok, method, err)
	}
}

func TestResponsesErrors(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"incorrect", 200, strings.ReplaceAll(success, "correct", "incorrect"), nil},
		{"uncertain", 200, strings.ReplaceAll(success, "correct", "uncertain"), ErrPending},
		{"unexpected", 200, strings.ReplaceAll(success, "correct", "yes"), ErrPending},
		{"refusal", 200, strings.ReplaceAll(success, "output_text", "refusal"), ErrPending},
		{"duplicate", 200, strings.ReplaceAll(success, message, message+","+message), ErrPending},
		{"duplicate verdict", 200, strings.Replace(success, "correct", `incorrect\",\"verdict\":\"correct`, 1), ErrPending},
		{"malformed JSON", 200, success + "!", ErrPending},
		{"bad verdict", 200, strings.ReplaceAll(success, "verdict", "wrong"), ErrPending},
		{"invalid content", 200, strings.ReplaceAll(success, "{\\\"", "!\\\""), ErrPending},
		{"partial", 200, strings.ReplaceAll(success, "completed", "incomplete"), ErrPending},
		{"empty", 200, `{"status":"completed","output":[]}`, ErrPending},
		{"one byte over limit", 200, success + strings.Repeat(" ", (64<<10)+1-len(success)), ErrPending},
		{"redirect", 307, success, ErrPending},
		{"authorization", 401, "secret", ErrPending},
		{"rate limited", 429, "secret", ErrRateLimited},
		{"offline", 503, "secret", ErrPending},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := testGrader(t, func(w http.ResponseWriter, r *http.Request) {
				if tc.status == 307 {
					if r.URL.Path != "/v1/responses" {
						t.Error("redirect followed")
					}
					w.Header().Set("Location", "/unexpected")
				}
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})
			ok, method, err := g.Check(t.Context(), prompt, model, nil, candidate)
			if ok || err != tc.want || (err == nil) != (method == "ai") {
				t.Fatalf("unexpected result %v, %q, %v", ok, method, err)
			}
		})
	}
}

func TestResponsesTimeout(t *testing.T) {
	wait := make(chan struct{})
	g := testGrader(t, func(http.ResponseWriter, *http.Request) { <-wait })
	defer close(wait)
	g.client.Timeout = 25 * time.Millisecond
	if _, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != ErrPending || g.active != 0 {
		t.Fatalf("expected a released slot on timeout, got %v", err)
	}
}

func TestResponsesConcurrency(t *testing.T) {
	started := make(chan struct{}, 4)
	wait := make(chan struct{})
	g := testGrader(t, func(w http.ResponseWriter, r *http.Request) {
		started <- struct{}{}
		<-wait
		_, _ = io.WriteString(w, success)
	})
	errs := make(chan error, 4)
	for range 4 {
		go func() {
			_, _, err := g.Check(t.Context(), prompt, model, nil, candidate)
			errs <- err
		}()
	}
	for range 4 {
		select {
		case <-started:
		case <-time.After(5 * time.Second):
			close(wait)
			t.Fatal("requests failed to start")
		}
	}
	_, _, err := g.Check(t.Context(), prompt, model, nil, candidate)
	if err != ErrRateLimited {
		t.Errorf("expected concurrent request limit, got %v", err)
	}
	if ok, _, err := g.Check(t.Context(), prompt, model, nil, model); !ok || err != nil {
		t.Error("local grading must continue during throttling")
	}
	close(wait)
	for range 4 {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
}
