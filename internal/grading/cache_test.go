package grading

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
)

type memoryGradeCache map[[32]byte]bool

func (c memoryGradeCache) CachedGrade(_ context.Context, key [32]byte) (bool, bool, error) {
	correct, found := c[key]
	return correct, found, nil
}

func (c memoryGradeCache) SaveGrade(_ context.Context, key [32]byte, correct bool) error {
	c[key] = correct
	return nil
}

func TestCachedVerdictsReuseNormalizedAnswers(t *testing.T) {
	for _, verdict := range []string{"correct", "incorrect"} {
		t.Run(verdict, func(t *testing.T) {
			cache := make(memoryGradeCache)
			secret := []byte("test secret")
			g := NewCached("sakura-test", "", cache, secret)
			var requests atomic.Int32
			serveGraders(t, g, func(w http.ResponseWriter, _ *http.Request) {
				requests.Add(1)
				_, _ = io.WriteString(w, strings.ReplaceAll(sakuraSuccess, "correct", verdict))
			}, unexpectedFallback(t))
			want := verdict == "correct"
			const ref = "The graph shows the pressure at 1.5 MPa."
			const answer = "The plot shows the pressure at 1.5 MPa"
			if ok, method, err := g.Check(t.Context(), prompt, ref, nil, answer+"."); ok != want || method != "ai" || err != nil {
				t.Fatalf("initial grade = %v, %q, %v", ok, method, err)
			}
			if requests.Load() != 1 || len(cache) != 1 {
				t.Fatal("the original verdict must come from the provider and be cached")
			}

			// A different server can serve the result even without provider keys.
			g = NewCached("", "", cache, secret)
			if ok, method, err := g.Check(t.Context(), prompt, ref, nil, "  The   plot shows\tthe pressure at  1.5 MPa "); ok != want || method != "ai" || err != nil {
				t.Fatalf("cached grade = %v, %q, %v", ok, method, err)
			}
			for _, input := range []struct {
				prompt, ref, answer string
				alternatives        []string
			}{
				{prompt + "\nNew passage", ref, answer, nil},
				{prompt, "The graph displays the pressure at 1.5 MPa.", answer, nil},
				{prompt, ref, answer, []string{"Pressure is shown in a plot."}},
				{prompt, ref, strings.ReplaceAll(answer, "1.5", "15"), nil},
				{prompt, ref, strings.ReplaceAll(answer, "MPa", "mPa"), nil},
				{prompt, ref, strings.ReplaceAll(answer, "plot shows", "plotshows"), nil},
			} {
				if _, method, err := g.Check(t.Context(), input.prompt, input.ref, input.alternatives, input.answer); method == "ai" || (err != nil && !errors.Is(err, ErrPending)) {
					t.Errorf("changed grading input received cached verdict: %+v, %q, %v", input, method, err)
				}
			}
			rotated := NewCached("", "", cache, []byte("new test secret"))
			if _, _, err := rotated.Check(t.Context(), prompt, ref, nil, answer); !errors.Is(err, ErrPending) {
				t.Fatalf("cache hit after key change: %v", err)
			}
		})
	}
}

func TestCachedTranslationRetriesPendingVerdict(t *testing.T) {
	cache := make(memoryGradeCache)
	g := NewCached("sakura-test", "", cache, []byte("test secret"))
	var requests atomic.Int32
	serveGraders(t, g, func(w http.ResponseWriter, _ *http.Request) {
		body := sakuraSuccess
		if requests.Add(1) == 1 {
			body = strings.ReplaceAll(body, "correct", "uncertain")
		}
		_, _ = io.WriteString(w, body)
	}, unexpectedFallback(t))
	const ref = "気圧が上昇した。"
	if _, _, err := g.CheckTranslation(t.Context(), prompt, ref, nil, "圧力が上がった。"); !errors.Is(err, ErrPending) || len(cache) != 0 {
		t.Fatalf("pending result should not be saved: %v, %d entries", err, len(cache))
	}
	for _, answer := range []string{"圧力が上がった。", "　圧力が上がった.  "} {
		if ok, method, err := g.CheckTranslation(t.Context(), prompt, ref, nil, answer); !ok || method != "ai" || err != nil {
			t.Fatalf("translation grade = %v, %q, %v", ok, method, err)
		}
	}
	if requests.Load() != 2 || len(cache) != 1 {
		t.Fatal("the definitive translation verdict should be reused")
	}
}
