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

func TestAdminDisabled(t *testing.T) {
	for _, token := range []string{"", strings.Repeat("a", 31), strings.Repeat("あ", 11), strings.Repeat(" ", 32), strings.Repeat("o", 32)} {
		t.Setenv("LEARN_ADMIN_TOKEN", token)
		h := New(nil, nil, &recorder{}, strings.Repeat("o", 32))
		if w := serve(h, request("GET", "/api/admin", "")); w.Code != 404 || strings.TrimSpace(w.Body.String()) != `{"error":"not_found"}` {
			t.Fatalf("expected hidden API, got %d %s", w.Code, w.Body)
		}
	}
}

func TestAdminRequiresBothCredentialsAndClientIP(t *testing.T) {
	token := strings.Repeat("a", 32)
	t.Setenv("LEARN_ADMIN_TOKEN", token)
	h := New(nil, nil, &recorder{}, "test-origin")
	for _, tc := range []struct {
		origin, ip string
		headers    []string
		status     int
	}{
		{"", "192.0.2.2", []string{"Bearer " + token}, 403},
		{"test-origin", "", []string{"Bearer " + token}, 403},
		{"test-origin", "192.0.2.2", nil, 401},
		{"test-origin", "192.0.2.2", []string{"Basic " + token}, 401},
		{"test-origin", "192.0.2.2", []string{"Bearer " + strings.Repeat("b", 32)}, 401},
		{"test-origin", "192.0.2.2", []string{"Bearer " + token, "Bearer " + token}, 401},
	} {
		r := request("GET", "/api/admin", "")
		r.Header.Set("X-Learn-Token", tc.origin)
		r.Header.Set("CF-Connecting-IP", tc.ip)
		for _, value := range tc.headers {
			r.Header.Add("Authorization", value)
		}
		w := serve(h, r)
		if w.Code != tc.status || (w.Code == 401 && w.Header().Get("WWW-Authenticate") != "Bearer") || strings.Contains(w.Body.String(), token) {
			t.Errorf("unexpected authorization response %d %s", w.Code, w.Body)
		}
	}
}

func TestAdminAggregatesGrading(t *testing.T) {
	token := strings.Repeat("a", 32)
	t.Setenv("LEARN_ADMIN_TOKEN", token)
	t.Setenv("COHERE_API_KEY", "cohere-fake")
	t.Setenv("DEEPINFRA_API_KEY", " ")
	t.Setenv("OPENAI_API_KEY", "openai-fake")
	t.Setenv("LEARN_REVISION", "test-revision")
	g := &fakeGrader{}
	h := New(&memoryRepo{}, g, &recorder{}, "")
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
	r.Header.Set("Authorization", "Bearer "+token)
	w := serve(h, r)
	var got adminReport
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || w.Code != 200 {
		t.Fatal(err, w.Code)
	}
	if got.Revision != "test-revision" || !maps.Equal(got.Providers, map[string]bool{"cohere": true, "deepinfra": false, "openai": true}) || !maps.Equal(got.Grading, map[string]uint64{"ai": 1, "exact": 1, "alternative": 1, "reject": 1, "pending": 1}) {
		t.Fatalf("unexpected aggregates: %+v", got)
	}
	for _, s := range []string{token, "cohere-fake", "openai-fake", "Iron", "鉄", "se-1-1"} {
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
	t.Setenv("LEARN_ADMIN_TOKEN", strings.Repeat("x", 32))
	a := newAdminState("origin")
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
