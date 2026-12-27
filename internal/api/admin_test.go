package api

import (
	"encoding/json"
	"maps"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/store"
)

func TestAdminAggregatesGrading(t *testing.T) {

	t.Setenv("COHERE_API_KEY", "cohere-fake")
	t.Setenv("DEEPINFRA_API_KEY", " ")
	t.Setenv("OPENAI_API_KEY", "openai-fake")
	t.Setenv("LEARN_REVISION", "test-revision")
	g := &fakeGrader{}
	h := New(&memoryRepo{}, g, &recorder{}, testOrigin, administrator)
	for _, tc := range []struct {
		method string
		err    error
		status int
	}{
		{"ai", nil, 200}, {"exact", nil, 200}, {"alternative", nil, 200}, {"reject", nil, 200},
		{"", grading.ErrPending, 503}, {"", grading.ErrRateLimited, 429},
	} {
		g.method, g.err = tc.method, tc.err
		if w := serve(h, request("POST", "/api/check", sample)); w.Code != tc.status {
			t.Fatal(w.Code)
		}
	}
	r := request("GET", "/api/admin", "")

	w := serve(h, r)
	var got adminReport
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || w.Code != 200 {
		t.Fatal(err, w.Code)
	}
	if got.Revision != "test-revision" || !maps.Equal(got.Providers, map[string]bool{"cohere": true, "deepinfra": false, "openai": true}) || !maps.Equal(got.Grading, map[string]uint64{"ai": 1, "exact": 1, "alternative": 1, "reject": 1, "pending": 1}) {
		t.Fatalf("unexpected aggregates: %+v", got)
	}
	for _, s := range []string{administrator.user.Name, "cohere-fake", "openai-fake", "Iron", "鉄", "se-1-1"} {
		if strings.Contains(w.Body.String(), s) {
			t.Fatal("non-aggregate field in report")
		}
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("cacheable admin report")
	}
	for range maxPerMinute {
		if w := serve(h, r); w.Code == http.StatusTooManyRequests {
			return
		}
	}
	t.Fatal("admin endpoint did not apply IP rate limit")
}

func TestConcurrentAdminSnapshots(t *testing.T) {

	a := newAdminState()
	var wg sync.WaitGroup
	for range 64 {
		wg.Go(func() {
			a.count("ai")
			a.count("unexpected")
			snapshot := a.report("", store.Catalog{})
			if snapshot.Subjects == nil || snapshot.Grading["ai"] == 0 || len(snapshot.Grading) != 5 {
				t.Error("invalid snapshot")
			}
		})
	}
	wg.Wait()
	if a.report("", store.Catalog{}).Grading["ai"] != 64 {
		t.Fatal("missing grading events")
	}
}
