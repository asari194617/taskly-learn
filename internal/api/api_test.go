package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/store"
)

type memoryRepo struct {
	dbErr                  error
	id                     string
	noAlternatives         bool
	exercise               store.Exercise
	emptyCatalog           bool
	catalogReads           int
	progress               store.Progress
	progressErr, recordErr error
	records                int
	lastSub                string
	recordedDay            int
	receipt                *store.Receipt
}

func (m *memoryRepo) Catalog(context.Context) (store.Catalog, error) {
	m.catalogReads++
	if m.emptyCatalog {
		return store.Catalog{}, nil
	}
	return store.Catalog{Subjects: []store.Subject{{
		ID: "science-english", Title: "科学技術英語",
		Units: []store.Unit{{ID: "se-1", Title: "基本構文", Questions: []store.Question{{ID: "se-1-1", Prompt: "鉄は硬い。", Required: true}}}},
	}}}, m.dbErr
}
func (m *memoryRepo) Overview(context.Context) (store.Overview, error) {
	return store.Overview{Subjects: []store.OverviewSubject{{
		ID: "science-english", Title: "科学技術英語",
		Units: []store.OverviewUnit{{ID: "se-1", Title: "基本構文", Questions: []store.OverviewQuestion{{ID: "se-1-1", Required: true}}}},
	}}}, m.dbErr
}

func (m *memoryRepo) Solution(_ context.Context, id string) (store.Solution, error) {
	m.id = id
	if m.noAlternatives {
		return store.Solution{Prompt: "鉄は硬い。", Model: "Iron is hard."}, nil
	}
	return store.Solution{Exercise: m.exercise, Prompt: "鉄は硬い。", Model: "Iron is hard.", Alternatives: []string{"Iron is rigid."}, Explanation: "補語を使う"}, m.dbErr
}
func (m *memoryRepo) Ping(context.Context) error { return m.dbErr }

func (m *memoryRepo) Progress(_ context.Context, sub string) (store.Progress, error) {
	m.lastSub = sub
	return m.progress, m.progressErr
}
func (m *memoryRepo) Replay(_ context.Context, sub, questionID, id string) (store.Receipt, error) {
	if m.progressErr != nil {
		return store.Receipt{}, m.progressErr
	}
	if m.receipt != nil && m.receipt.ID == id && sub == m.lastSub {
		receipt := *m.receipt
		receipt.Replayed = true
		return receipt, nil
	}
	return store.Receipt{}, sql.ErrNoRows
}

func (m *memoryRepo) Record(_ context.Context, sub, questionID string, attempt store.Attempt, day int) (store.Receipt, error) {
	m.lastSub = sub
	m.recordedDay = day
	m.records++
	if m.recordErr != nil {
		return store.Receipt{}, m.recordErr
	}
	m.receipt = &store.Receipt{Attempt: attempt, History: store.History{Last: attempt.Correct, Daily: map[int]int{day: m.records}}}
	return *m.receipt, nil
}

type recorder struct {
	events   []string
	failures []string
}

func (m *recorder) Record(name string, _ time.Duration) { m.events = append(m.events, name) }
func (m *recorder) Error(err error)                     { m.failures = append(m.failures, err.Error()) }

type fakeGrader struct {
	method            string
	err               error
	answer            string
	prompt            string
	translationPrompt string
}

func (g *fakeGrader) Check(_ context.Context, prompt, _ string, _ []string, answer string) (bool, string, error) {
	g.answer = answer
	g.prompt = prompt
	return true, g.method, g.err
}

func (g *fakeGrader) CheckTranslation(_ context.Context, prompt, _ string, _ []string, answer string) (bool, string, error) {
	g.answer = answer
	g.translationPrompt = prompt
	return true, g.method, g.err
}

func TestHealthReportsOnlyCompletedRevision(t *testing.T) {
	const revision = "0123456789abcdef0123456789abcdef01234567"
	path := filepath.Join(t.TempDir(), "complete")
	t.Setenv("LEARN_REVISION", revision)
	t.Setenv("LEARN_DEPLOYED_FILE", path)
	repo := &memoryRepo{}
	h := New(repo, nil, &recorder{}, testOrigin, learner)
	check := func(status int, live, deployed string) {
		t.Helper()
		w := serve(h, request("GET", "/healthz", ""))
		if w.Code != status || w.Header().Get("X-Learn-Revision") != live ||
			w.Header().Get("X-Learn-Deployed-Revision") != deployed {
			t.Fatalf("health status %d, headers %v", w.Code, w.Header())
		}
		if status == 200 && w.Body.String() != "{\"status\":\"ok\"}\n" {
			t.Fatalf("unexpected health body %q", w.Body.String())
		}
	}
	check(200, revision, "")
	for _, value := range []string{"old\n", revision + "\nextra\n", revision + "\n"} {
		if err := os.WriteFile(path, []byte(value), 0644); err != nil {
			t.Fatal(err)
		}
		if value == revision+"\n" {
			check(200, revision, revision)
		} else {
			check(200, revision, "")
		}
	}
	repo.dbErr = errors.New("offline")
	check(503, "", "")
	repo.dbErr = nil
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	check(200, revision, "")
}

func TestWritingPromptIncludesOptionalPassage(t *testing.T) {
	for _, tc := range []struct {
		format, passage, want string
	}{
		{"writing", "", "鉄は硬い。"},
		{"writing", "Use an adjective.", "鉄は硬い。\nUse an adjective."},
		{"rewrite", "Iron has high hardness.", "鉄は硬い。\nIron has high hardness."},
		{"composition", "Describe the material.\nUse one sentence.", "鉄は硬い。\nDescribe the material.\nUse one sentence."},
	} {
		t.Run(tc.format, func(t *testing.T) {
			repo := &memoryRepo{exercise: store.Exercise{Format: tc.format, Passage: tc.passage}}
			g := &fakeGrader{method: "ai"}
			h := New(repo, g, &recorder{}, testOrigin, learner)
			w := serve(h, request("POST", "/api/check", sample))
			if w.Code != 200 || g.prompt != tc.want || g.answer != "Iron is hard." || g.translationPrompt != "" {
				t.Errorf("status = %d, English prompt = %q, translation prompt = %q, answer = %q", w.Code, g.prompt, g.translationPrompt, g.answer)
			}
		})
	}
}

func TestChoiceAndTranslationDispatch(t *testing.T) {
	repo := &memoryRepo{exercise: store.Exercise{
		Format: "grammar", Passage: "Choose the correct sentence.", Options: []string{"Iron is hard.", "Iron is soft."},
	}}
	g := &fakeGrader{method: "ai"}
	h := New(repo, g, &recorder{}, testOrigin, learner)
	for _, tc := range []struct {
		answer string
		status int
		method string
	}{
		{"Iron is hard.", 200, "exact"},
		{"Iron is soft.", 200, "reject"},
		{"Iron is rigid.", 400, ""},
	} {
		body := fmt.Sprintf(`{"questionId":"se-1-1","answer":%q}`, tc.answer)
		w := serve(h, request("POST", "/api/check", body))
		if w.Code != tc.status || !strings.Contains(w.Body.String(), fmt.Sprintf("%q", tc.method)) && tc.status == 200 {
			t.Errorf("choice %q: %d %s", tc.answer, w.Code, w.Body)
		}
	}
	if g.answer != "" || repo.records != 2 {
		t.Fatalf("a choice used the grader or an invalid option recorded progress")
	}
	repo.exercise = store.Exercise{Format: "translation", Passage: "Iron is hard."}
	body := `{"questionId":"se-1-1","answer":"鉄は硬い"}`
	w := serve(h, request("POST", "/api/check", body))
	if w.Code != 200 || g.translationPrompt != "鉄は硬い。\nIron is hard." || g.answer != "鉄は硬い" {
		t.Fatalf("translation did not receive the source text and answer: %d", w.Code)
	}
}

func request(method, path, body string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json; charset=UTF-8")
	r.Header.Set("X-Learn-Token", testOrigin)
	r.Header.Set("CF-Connecting-IP", "192.0.2.8")
	if method == "POST" {
		r.Header.Set("Origin", "https://learn.taskly.iy0306.com")
		r.Header.Set("X-Learn-Account", learner.user.Sub)
	}
	return r
}
func serve(h http.Handler, r *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

const sample = `{"questionId":"se-1-1","answer":"Iron is hard."}`

func TestRequestCancellationAndDependencyTimeouts(t *testing.T) {
	for _, cause := range []error{context.Canceled, context.DeadlineExceeded} {
		for _, tc := range []struct {
			path, alert string
			status      int
			repo        memoryRepo
			auth        testAuth
			grader      fakeGrader
		}{
			{"/healthz", "health_failed", 503, memoryRepo{dbErr: cause}, learner, fakeGrader{}},
			{"/internal/ready", "catalog_failed", 503, memoryRepo{dbErr: cause}, learner, fakeGrader{}},
			{"/auth/session", "identity_failed", 503, memoryRepo{}, testAuth{err: errors.New("unavailable")}, fakeGrader{}},
			{"/api/catalog", "catalog_failed", 500, memoryRepo{dbErr: cause}, learner, fakeGrader{}},
			{"/api/catalog", "progress_failed", 503, memoryRepo{progressErr: cause}, learner, fakeGrader{}},
			{"/api/overview", "catalog_failed", 500, memoryRepo{dbErr: cause}, learner, fakeGrader{}},
			{"/api/overview", "progress_failed", 503, memoryRepo{progressErr: cause}, learner, fakeGrader{}},
			{"/api/check", "lookup_failed", 500, memoryRepo{dbErr: cause}, learner, fakeGrader{}},
			{"/api/check", "grading_unavailable", 503, memoryRepo{}, learner, fakeGrader{err: grading.ErrPending}},
			{"/api/check", "record_failed", 503, memoryRepo{recordErr: cause}, learner, fakeGrader{method: "exact"}},
		} {
			t.Run(tc.alert+tc.path+"/"+cause.Error(), func(t *testing.T) {
				m := &recorder{}
				h := New(&tc.repo, &tc.grader, m, testOrigin, tc.auth)
				route := routes[tc.path]
				r := request(route.method, tc.path, sample)
				want := []string{tc.alert}
				if cause == context.Canceled {
					ctx, cancel := context.WithCancel(r.Context())
					cancel()
					r = r.WithContext(ctx)
					want = nil
				}
				w := serve(h, r)
				if w.Code != tc.status || !slices.Contains(m.events, "http."+route.name+".error") || !slices.Equal(m.failures, want) {
					t.Fatalf("status %d, metrics %+v, want status %d and alerts %v", w.Code, m, tc.status, want)
				}
			})
		}
	}
}

func TestWritingFlow(t *testing.T) {
	repo := &memoryRepo{}
	m := &recorder{}
	h := New(repo, grading.New("", ""), m, testOrigin, learner)
	w := serve(h, request("GET", "/api/catalog", ""))
	if w.Code != 200 || !strings.Contains(w.Body.String(), "鉄は硬い。") || strings.Contains(w.Body.String(), "Iron") {
		t.Fatal(w.Code, w.Body.String())
	}
	for header, want := range map[string]string{"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8"} {
		if val := w.Header().Get(header); val != want {
			t.Errorf("%s=%q", header, val)
		}
	}
	for _, tc := range []struct {
		answer, method string
		correct        bool
	}{
		{" Iron   is hard ", "exact", true}, {"Iron is rigid.", "alternative", true}, {"???", "reject", false},
	} {
		body := fmt.Sprintf(`{"questionId":"se-1-1","answer":%q}`, tc.answer)
		w = serve(h, request("POST", "/api/check", body))
		var got result
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if w.Code != 200 || got.Correct != tc.correct || got.Method != tc.method || got.Model != "Iron is hard." ||
			!slices.Equal(got.Alternatives, []string{"Iron is rigid."}) || got.Explanation != "補語を使う" || repo.id != "se-1-1" {
			t.Errorf("wrong result: %d %+v", w.Code, got)
		}
	}
	want := []string{"http.catalog.ok", "grading.exact", "http.check.ok", "grading.alternative", "http.check.ok", "grading.reject", "http.check.ok"}
	if !slices.Equal(m.events, want) || len(m.failures) > 0 {
		t.Errorf("unexpected telemetry: %+v", m)
	}
}

func TestFailuresAreRedacted(t *testing.T) {
	private := errors.New("sensitive data")
	for _, tc := range []struct {
		path, method      string
		dbErr, gradingErr error
		status            int
		code, event       string
	}{
		{"/api/check", "POST", private, nil, 500, "internal_error", "lookup_failed"},
		{"/api/catalog", "GET", private, nil, 500, "internal_error", "catalog_failed"},
		{"/api/overview", "GET", private, nil, 500, "internal_error", "catalog_failed"},
		{"/healthz", "GET", private, nil, 503, "internal_error", "health_failed"},
		{"/api/check", "POST", fmt.Errorf("no question: %w", sql.ErrNoRows), nil, 404, "not_found", ""},
		{"/api/check", "POST", nil, grading.ErrPending, 503, "grading_unavailable", "grading_unavailable"},
		{"/api/check", "POST", nil, grading.ErrRateLimited, 429, "rate_limited", ""},
		{"/api/check", "POST", nil, nil, 503, "grading_unavailable", "grading_unavailable"},
		{"/api/check", "GET", nil, nil, 405, "method_not_allowed", ""},
		{"/api/catalog", "POST", nil, nil, 405, "method_not_allowed", ""},
		{"/api/overview", "POST", nil, nil, 405, "method_not_allowed", ""},
		{"/unknown", "GET", nil, nil, 404, "not_found", ""},
	} {
		t.Run(tc.path+"/"+tc.code, func(t *testing.T) {
			m := &recorder{}
			g := &fakeGrader{err: tc.gradingErr, method: "sensitive data"}
			repo := &memoryRepo{dbErr: tc.dbErr}
			h := New(repo, g, m, testOrigin, learner)
			w := serve(h, request(tc.method, tc.path, sample))
			if repo.records != 0 {
				t.Error("failed request recorded progress")
			}
			if w.Code != tc.status || strings.TrimSpace(w.Body.String()) != `{"error":"`+tc.code+`"}` {
				t.Fatalf("unexpected response %d %s", w.Code, w.Body.String())
			}
			if strings.Join(m.failures, ",") != tc.event || strings.Contains(fmt.Sprint(m.events), "sensitive data") {
				t.Fatal(m)
			}
			if tc.dbErr != nil && g.answer != "" {
				t.Fatal("graded despite DB failure")
			}
			if tc.status == 405 && w.Header().Get("Allow") == "" {
				t.Fatal("missing Allow")
			}
			if tc.status == 429 && w.Header().Get("Retry-After") == "" {
				t.Fatal("missing Retry-After")
			}
			if w.Header().Get("X-Learn-Revision") != "" {
				t.Fatal("revision leaked on failure")
			}
		})
	}
}

func TestNoAlternativesIsEmptyArray(t *testing.T) {
	h := New(&memoryRepo{noAlternatives: true}, grading.New("", ""), &recorder{}, testOrigin, learner)
	w := serve(h, request("POST", "/api/check", sample))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"alternatives":[]`) {
		t.Error(w.Code, w.Body.String())
	}
}

func TestRejectAmbiguousContentType(t *testing.T) {
	r := request("POST", "/api/check", sample)
	r.Header.Add("Content-Type", "text/plain")
	if w := serve(New(nil, nil, &recorder{}, testOrigin, learner), r); w.Code != 400 {
		t.Fatal(w.Code)
	}
}

func TestReplaySkipsGradingAndAccounting(t *testing.T) {
	const body = `{"questionId":"se-1-1","answer":"Iron is hard.","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620"}`
	repo := &memoryRepo{}
	gradingService := &fakeGrader{method: "ai"}
	m := &recorder{}
	h := New(repo, gradingService, m, testOrigin, learner)
	// Neither a failed lookup nor a pending grade consumes an attempt.
	repo.progressErr = errors.New("read failure")
	if w := serve(h, request("POST", "/api/check", body)); w.Code != 503 || gradingService.answer != "" {
		t.Fatal(w.Code, w.Body)
	}
	repo.progressErr = nil
	gradingService.err = grading.ErrPending
	if w := serve(h, request("POST", "/api/check", body)); w.Code != 503 || repo.records != 0 {
		t.Fatal(w.Code, w.Body)
	}
	gradingService.err = nil
	if w := serve(h, request("POST", "/api/check", body)); w.Code != 200 || repo.records != 1 {
		t.Fatal(w.Code, w.Body)
	}
	// Discard the successful response. The provider is down when we retry.
	gradingService.err = grading.ErrPending
	gradingService.answer = ""
	w := serve(h, request("POST", "/api/check", body))
	var got result
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || w.Code != 200 || !got.Correct || !got.Replayed || got.Method != "ai" || repo.records != 1 || gradingService.answer != "" {
		t.Fatal(w.Code, w.Body)
	}
	if strings.Count(strings.Join(m.events, ","), "grading.ai") != 1 {
		t.Fatal(m.events)
	}
}

type concurrentAttemptRepo struct {
	memoryRepo
	winner store.Receipt
	losing store.Attempt
}

func (m *concurrentAttemptRepo) Record(_ context.Context, _, _ string, attempt store.Attempt, _ int) (store.Receipt, error) {
	m.losing = attempt
	return m.winner, nil
}

func TestConcurrentAttemptReturnsStoredGradeWithoutCountingLosingGrade(t *testing.T) {
	const attemptID = "99fa97c0-526a-492c-ab9f-beed7e377620"
	// Simulate another request committing after this request's Replay missed.
	repo := &concurrentAttemptRepo{winner: store.Receipt{
		Attempt:  store.Attempt{ID: attemptID, Correct: false, Method: "reject"},
		History:  store.History{Last: true, Correct: 1, Daily: map[int]int{20814: 2}},
		Replayed: true,
	}}
	metrics := &recorder{}
	h := New(repo, &fakeGrader{method: "ai"}, metrics, testOrigin, administrator)
	body := fmt.Sprintf(`{"questionId":"se-1-1","answer":"Iron is hard.","attemptId":%q}`, attemptID)
	w := serve(h, request("POST", "/api/check", body))
	if want := (store.Attempt{ID: attemptID, Correct: true, Method: "ai"}); repo.losing != want {
		t.Fatalf("attempt offered for recording = %+v, want %+v", repo.losing, want)
	}
	var grade result
	if err := json.Unmarshal(w.Body.Bytes(), &grade); err != nil || w.Code != 200 ||
		!grade.Replayed || grade.Correct || grade.Method != "reject" || !grade.History.Last ||
		grade.History.Correct != 1 || grade.History.Daily[20814] != 2 {
		t.Fatalf("expected the stored verdict and current history, got %d %s (%v)", w.Code, w.Body, err)
	}
	if !slices.Equal(metrics.events, []string{"http.check.ok"}) || len(metrics.failures) != 0 {
		t.Fatalf("unexpected replay metrics: %+v", metrics)
	}

	w = serve(h, request("GET", "/api/admin", ""))
	var admin adminReport
	if err := json.Unmarshal(w.Body.Bytes(), &admin); err != nil || w.Code != 200 || len(admin.Grading) == 0 {
		t.Fatalf("could not read grading counts: %d %s (%v)", w.Code, w.Body, err)
	}
	for method, count := range admin.Grading {
		if count != 0 {
			t.Errorf("replay incremented %s count to %d", method, count)
		}
	}
}
