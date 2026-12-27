package grading

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestPaymentCooldown(t *testing.T) {
	g := NewRouter("o", "c", "d")
	now := time.Now()
	g.now = func() time.Time { return now }
	var deep, fast, aya atomic.Int32
	routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case qwenPath:
			if deep.Add(1) == 1 {
				w.WriteHeader(http.StatusPaymentRequired)
				return
			}
			_, _ = io.WriteString(w, qwenSuccess)
		case openAIPath:
			fast.Add(1)
			var req struct {
				Model, Input string
				Tier         string `json:"service_tier"`
			}
			var data struct{ Answer string }
			if json.NewDecoder(r.Body).Decode(&req) != nil || req.Model != "gpt-6-luna" || req.Tier != "fast" ||
				json.Unmarshal([]byte(req.Input), &data) != nil || data.Answer != normalize(candidate) ||
				r.Header.Get("Authorization") != "Bearer o" {
				t.Error("invalid Fast fallback")
			}
			_, _ = io.WriteString(w, success)
		case ayaPath:
			aya.Add(1)
			_, _ = io.WriteString(w, ayaSuccess)
		}
	})
	check := func(answer string) {
		t.Helper()
		if ok, method, err := g.Check(t.Context(), prompt, model, nil, answer); !ok || err != nil || method != "ai" {
			t.Fatalf("unexpected result %v, %q, %v", ok, method, err)
		}
	}
	check(candidate)
	check(short)
	now = now.Add(10*time.Minute - time.Nanosecond)
	check(candidate)
	if deep.Load() != 1 || fast.Load() != 2 || aya.Load() != 1 {
		t.Fatal("only DeepInfra should be paused")
	}
	now = now.Add(time.Nanosecond)
	check(candidate)
	if deep.Load() != 2 || fast.Load() != 2 {
		t.Fatal("DeepInfra should resume at the exact expiry")
	}
}

func TestPaymentFailure(t *testing.T) {
	for _, tc := range []struct {
		name, key string
		status    int
		want      error
		calls     int32
	}{
		{"no GPT key", "", 0, ErrPending, 1},
		{"GPT payment", "o", 402, ErrPending, 2},
		{"GPT throttled", "o", 429, ErrRateLimited, 2},
		{"GPT unavailable", "o", 503, ErrPending, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := NewRouter(tc.key, "c", "d")
			var calls atomic.Int32
			routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.URL.Path == qwenPath {
					w.WriteHeader(http.StatusPaymentRequired)
					return
				}
				if r.URL.Path != openAIPath || tc.status == 0 {
					t.Error("unexpected fallback")
					return
				}
				w.WriteHeader(tc.status)
			})
			if _, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != tc.want || calls.Load() != tc.calls || g.active != 0 {
				t.Fatalf("unexpected error %v after %d requests", err, calls.Load())
			}
		})
	}
}

func TestPaymentFallbackBudget(t *testing.T) {
	g := NewRouter("o", "c", "d")
	for range 29 {
		if !g.acquire(time.Now()) {
			t.Fatal("unexpected throttle")
		}
		g.release()
	}
	var calls atomic.Int32
	routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusPaymentRequired)
	})
	if _, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != ErrRateLimited || calls.Load() != 1 {
		t.Fatal("fallback must not exceed the shared budget")
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestPaymentSharedDeadline(t *testing.T) {
	g := NewRouter("o", "c", "d")
	var first time.Time
	g.client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		deadline, ok := r.Context().Deadline()
		if !ok {
			t.Error("missing request deadline")
		}
		status := http.StatusPaymentRequired
		if first.IsZero() {
			first = deadline
		} else {
			if !first.Equal(deadline) {
				t.Error("fallback must reuse the original deadline")
			}
			status = http.StatusOK
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(success))}, nil
	})
	if ok, _, err := g.Check(t.Context(), prompt, model, nil, candidate); err != nil || !ok {
		t.Fatal("expected successful fallback")
	}
}

func TestConcurrentPayments(t *testing.T) {
	g := NewRouter("o", "c", "d")
	var fast atomic.Int32
	routerMock(t, g, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == qwenPath {
			w.WriteHeader(http.StatusPaymentRequired)
			return
		}
		fast.Add(1)
		_, _ = io.WriteString(w, success)
	})
	results := make(chan error, 4)
	for range 4 {
		go func() {
			_, _, err := g.Check(t.Context(), prompt, model, nil, candidate)
			results <- err
		}()
	}
	for range 4 {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	if fast.Load() != 4 || g.active != 0 || g.selectProvider(prompt, []string{model}, candidate) != &g.openAI {
		t.Fatal("expected one successful grade per request and a shared cooldown")
	}
}
