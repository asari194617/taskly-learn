// Package integration exercises the HTTP contract with the migrated MySQL
// catalog. The tests use a synthetic account and an unconfigured AI grader.
package integration

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/asari194617/taskly-learn/internal/api"
	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/store"
	_ "github.com/go-sql-driver/mysql"
)

const (
	testSub        = "18446744073709551610"
	learnerSession = "learner." + testSub
	adminSession   = "admin." + testSub
	originToken    = "integration-origin"
	clientIP       = "192.0.2.1"
	model          = "This graph shows the relationship between time and temperature."
	alternative    = "This graph shows how temperature changes over time."
)

type discardMetrics struct{}

func (discardMetrics) Record(string, time.Duration) {}
func (discardMetrics) Error(error)                  {}

func start(t *testing.T, token string) (*httptest.Server, *sql.DB) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_DSN to run against migrated MySQL")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if progress, err := store.New(db).Progress(t.Context(), testSub); err != nil || len(progress) != 0 {
		t.Fatal("expected an unused test account", err)
	}
	t.Cleanup(func() {
		cleanup, err := sql.Open("mysql", dsn)
		if err != nil {
			t.Error(err)
			return
		}
		defer cleanup.Close()
		if _, err := cleanup.Exec("DELETE FROM question_progress WHERE user_id = CAST(CAST(? AS CHAR) AS UNSIGNED)", testSub); err != nil {
			t.Error(err)
		}
	})
	srv := httptest.NewServer(api.New(store.New(db), grading.New("", ""), discardMetrics{}, token, browserAuth{}))
	t.Cleanup(srv.Close)
	return srv, db
}

func request(t *testing.T, srv *httptest.Server, method, path, body, token, ip string, want int, session ...string) []byte {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		req.Header.Set("X-Learn-Token", token)
	}
	if ip != "" {
		req.Header.Set("CF-Connecting-IP", ip)
	}
	value := learnerSession
	if len(session) > 0 {
		value = session[0]
	}
	if value != "" {
		req.AddCookie(&http.Cookie{Name: "learn_test_session", Value: value})
	}
	if method == "POST" {
		req.Header.Set("Content-Type", "application/json; charset=utf-8")
		req.Header.Set("Origin", "https://learn.taskly.iy0306.com")
		req.Header.Set("X-Learn-Account", testSub)
	}
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if !strings.Contains(resp.Header.Get("X-Robots-Tag"), "noindex") || resp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("%s %s is indexable or cacheable", method, path)
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != want {
		t.Fatalf("%s %s returned %d, want %d: %.120s", method, path, resp.StatusCode, want, data)
	}
	return data
}

func submission(answer string) string {
	body, _ := json.Marshal(map[string]string{"questionId": "se-1-1", "answer": answer})
	return string(body)
}

func TestIntegrationWriting(t *testing.T) {
	srv, _ := start(t, originToken)
	request(t, srv, "GET", "/healthz", "", "", "", 200)
	data := request(t, srv, "GET", "/api/catalog", "", originToken, clientIP, 200)
	// Do not let newly added solution fields silently leak into the initial response.
	type question struct {
		store.Exercise
		ID, Prompt, Hint string
		Required         bool
		GeneralChoice    bool
		Figure           *struct{ Src, Alt string }
	}
	var catalog struct {
		Account struct {
			ID, Name string
			Admin    bool
		}
		Progress store.Progress
		Subjects []struct {
			ID, Title, Theme, Icon, Artwork string
			Units                           []struct {
				ID, Title  string
				Questions  []question
				Vocabulary []store.VocabularyTerm
			}
		}
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&catalog); err != nil {
		t.Fatal(err)
	}
	if catalog.Account.ID != testSub || catalog.Account.Name == "" || catalog.Account.Admin || catalog.Progress == nil || len(catalog.Progress) != 0 {
		t.Fatal("missing learner account or invalid initial history")
	}
	var first question
	for _, subject := range catalog.Subjects {
		if subject.ID == "science-english" && len(subject.Units) > 0 && len(subject.Units[0].Questions) > 0 {
			first = subject.Units[0].Questions[0]
			if terms := subject.Units[0].Vocabulary; len(terms) == 0 || terms[0].Term != "graph" || terms[0].Meaning != "グラフ" {
				t.Fatal("missing vocabulary in learner catalog")
			}
		}
	}
	if first.ID != "se-1-1" || !first.Required || first.Hint == "" ||
		first.Prompt != "このグラフは時間と温度の関係を示している。" || bytes.Contains(data, []byte(model)) {
		t.Fatalf("unexpected initial question: %+v", first)
	}
	for _, tc := range []struct {
		name, answer, method string
		correct              bool
	}{
		{"model", model, "exact", true},
		{"spaces and omitted period", "  This   graph shows the\t relationship between time and temperature  ", "exact", true},
		{"alternative", strings.TrimSuffix(alternative, "."), "alternative", true},
		{"unrelated", "Apples are delicious.", "reject", false},
		{"minimum length", "x", "reject", false},
		{"maximum length", strings.Repeat("文", 500), "reject", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data := request(t, srv, "POST", "/api/check", submission(tc.answer), originToken, clientIP, 200)
			var result struct {
				Correct                    *bool
				Method, Model, Explanation string
				Alternatives               []string
				History                    store.History
			}
			if err := json.Unmarshal(data, &result); err != nil {
				t.Fatal(err)
			}
			if result.History.Last != tc.correct || len(result.History.Daily) == 0 || result.Correct == nil || *result.Correct != tc.correct || result.Method != tc.method ||
				result.Model != model || !slices.Contains(result.Alternatives, alternative) || result.Explanation == "" {
				t.Fatalf("unexpected feedback: %s", data)
			}
		})
	}
	// Read the persisted account state via a fresh request.
	data = request(t, srv, "GET", "/api/catalog", "", originToken, clientIP, 200)
	if err := json.Unmarshal(data, &catalog); err != nil {
		t.Fatal(err)
	}
	history := catalog.Progress[first.ID]
	attempts := 0
	for _, n := range history.Daily {
		attempts += n
	}
	if len(catalog.Progress) != 1 || history.Last || history.Correct != 3 || attempts != 6 {
		t.Fatalf("wrong stored history: %+v", catalog.Progress)
	}
	data = request(t, srv, "GET", "/api/overview", "", originToken, clientIP, 200)
	var overview struct {
		store.Overview
		Account struct {
			ID, Name string
			Admin    bool
		}
		Progress store.Progress
	}
	dec = json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&overview); err != nil {
		t.Fatal(err)
	}
	wantHistory := func(left, right store.History) bool {
		return left.Last == right.Last && left.Correct == right.Correct && maps.Equal(left.Daily, right.Daily)
	}
	if overview.Account != catalog.Account || !maps.EqualFunc(overview.Progress, catalog.Progress, wantHistory) ||
		len(overview.Subjects) != len(catalog.Subjects) {
		t.Fatal("overview did not report the same learner and history as the catalog")
	}
}

func TestIntegrationInvalidRequests(t *testing.T) {
	srv, _ := start(t, originToken)
	request(t, srv, "GET", "/api/catalog", "", "", clientIP, 403)
	request(t, srv, "GET", "/api/catalog", "", originToken, "not-an-ip", 403)
	request(t, srv, "GET", "/api/check", "", originToken, clientIP, 405)
	request(t, srv, "GET", "/api/unknown", "", originToken, clientIP, 404)

	for _, tc := range []struct{ name, body string }{
		{"empty", ""},
		{"not an object", "[]"},
		{"truncated", `{"answer":`},
		{"missing closing brace", `{"answer":"hello"`},
		{"control character", submission("bad\x00answer")},
		{"unpaired surrogate", `{"questionId":"se-1-1","answer":"\uD800"}`},
		{"missing answer", `{"questionId":"se-1-1"}`},
		{"unknown field", `{"questionId":"se-1-1","answer":"a","correct":true}`},
		{"duplicate key", `{"questionId":"se-1-1","answer":"a","answer":"b"}`},
		{"two objects", submission("x") + " {}"},
		{"invalid id", `{"questionId":"abc def","answer":"x"}`},
		{"non-string", `{"questionId":"se-1-1","answer":3}`},
		{"blank", submission(" \t　 ")},
		{"too many characters", submission(strings.Repeat("文", 501))},
		{"oversized body", submission("x") + strings.Repeat(" ", 8192)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data := request(t, srv, "POST", "/api/check", tc.body, originToken, clientIP, 400)
			assertError(t, data, "invalid_input")
		})
	}
	data := request(t, srv, "POST", "/api/check", `{"questionId":"missing","answer":"x"}`, originToken, clientIP, 404)
	assertError(t, data, "not_found")

	// This plausible paraphrase would use the AI service. An unavailable
	// grader must never produce a false incorrect result or disclose answers.
	data = request(t, srv, "POST", "/api/check", submission("The chart illustrates how the temperature varies with time."), originToken, clientIP, 503)
	assertError(t, data, "grading_unavailable")
	data = request(t, srv, "GET", "/api/catalog", "", originToken, clientIP, 200)
	var catalog struct{ Progress store.Progress }
	if err := json.Unmarshal(data, &catalog); err != nil || len(catalog.Progress) != 0 {
		t.Fatal("failed requests affected learning history")
	}
}

func assertError(t *testing.T, data []byte, code string) {
	t.Helper()
	var result map[string]string
	if err := json.Unmarshal(data, &result); err != nil || len(result) != 1 || result["error"] != code {
		t.Fatalf("expected only error %q, got %s", code, data)
	}
}

func TestIntegrationClientLimits(t *testing.T) {
	srv, _ := start(t, originToken)
	for range 60 {
		request(t, srv, "POST", "/api/check", submission(model), originToken, clientIP, 200)
	}
	data := request(t, srv, "GET", "/api/catalog", "", originToken, clientIP, 429)
	assertError(t, data, "rate_limited")
	request(t, srv, "GET", "/api/catalog", "", originToken, "2001:db8::1", 200)
	request(t, srv, "GET", "/healthz", "", "", "", 200)
}

func TestIntegrationDatabaseOutage(t *testing.T) {
	srv, db := start(t, originToken)
	request(t, srv, "GET", "/healthz", "", "", "", 200)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	assertError(t, request(t, srv, "GET", "/healthz", "", "", "", 503), "internal_error")
	assertError(t, request(t, srv, "GET", "/api/catalog", "", originToken, clientIP, 500), "internal_error")
	assertError(t, request(t, srv, "POST", "/api/check", submission(model), originToken, clientIP, 500), "internal_error")
}

func TestIntegrationAdmin(t *testing.T) {

	t.Setenv("LEARN_REVISION", "test-revision")
	t.Setenv("SAKURA_AI_ENGINE_API_KEY", "test-config")
	t.Setenv("OPENAI_API_KEY", "")
	srv, db := start(t, originToken)

	request(t, srv, "GET", "/api/admin", "", "", clientIP, 403, adminSession)
	request(t, srv, "GET", "/api/admin", "", originToken, clientIP, 403)
	request(t, srv, "GET", "/api/admin", "", originToken, clientIP, 401, "")
	request(t, srv, "POST", "/api/admin", "", originToken, clientIP, 405, adminSession)
	for _, answer := range []string{model, alternative, "Nonsense."} {
		request(t, srv, "POST", "/api/check", submission(answer), originToken, clientIP, 200)
	}
	request(t, srv, "POST", "/api/check", submission("The chart illustrates how the temperature varies with time."), originToken, clientIP, 503)
	data := request(t, srv, "GET", "/api/admin", "", originToken, clientIP, 200, adminSession)
	var got struct {
		Revision  string
		Providers map[string]bool
		Grading   map[string]int
		Subjects  []struct {
			ID, Title string
			Units     []struct {
				ID, Title       string
				Total, Required int
			}
		}
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&got); err != nil {
		t.Fatal(err)
	}
	if got.Revision != "test-revision" || !maps.Equal(got.Providers, map[string]bool{"sakura": true, "openai": false}) ||
		!maps.Equal(got.Grading, map[string]int{"exact": 1, "alternative": 1, "reject": 1, "pending": 1, "ai": 0}) {
		t.Fatal("incorrect provider configuration or grading aggregates")
	}
	total, required := 0, 0
	for _, subject := range got.Subjects {
		if subject.ID != "science-english" {
			continue
		}
		if subject.Title != "科学技術英語" || len(subject.Units) != 11 {
			t.Fatal("unexpected science English curriculum")
		}
		for _, unit := range subject.Units {
			if unit.ID == "" || unit.Title == "" || unit.Required != 5 || unit.Total < unit.Required {
				t.Errorf("unexpected unit: %+v", unit)
			}
			total += unit.Total
			required += unit.Required
		}
	}
	if total != 115 || required != 55 {
		t.Fatalf("got %d questions (%d required)", total, required)
	}
	for _, value := range []string{testSub, originToken, clientIP, "test-config", model, alternative, "Nonsense."} {
		if bytes.Contains(data, []byte(value)) {
			t.Fatal("unexpected raw value in dashboard response")
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	assertError(t, request(t, srv, "GET", "/api/admin", "", originToken, clientIP, 500, adminSession), "internal_error")
}

func TestIntegrationSessionGuards(t *testing.T) {
	srv, _ := start(t, originToken)
	srv.Client().CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	request(t, srv, "GET", "/auth/start", "", originToken, clientIP, 303, "")
	request(t, srv, "POST", "/auth/logout", "", originToken, clientIP, 303)
	for _, path := range []string{"/api/catalog", "/api/overview", "/auth/session", "/api/admin"} {
		assertError(t, request(t, srv, "GET", path, "", originToken, clientIP, 401, ""), "unauthorized")
	}
	assertError(t, request(t, srv, "POST", "/api/check", submission(model), originToken, clientIP, 401, "learner.42"), "unauthorized")
	request(t, srv, "GET", "/internal/ready", "", "", clientIP, 403, "")
	for _, tc := range []struct{ path, session, want string }{
		{"/internal/ready", "", `{"status":"ok"}`},
		{"/auth/session", learnerSession, `{"admin":false}`},
		{"/auth/session", adminSession, `{"admin":true}`},
	} {
		data := request(t, srv, "GET", tc.path, "", originToken, clientIP, 200, tc.session)
		if strings.TrimSpace(string(data)) != tc.want {
			t.Errorf("unexpected %s response: %s", tc.path, data)
		}
	}
}

func TestIntegrationReplay(t *testing.T) {
	srv, db := start(t, originToken)
	const id = "ac240d17-8ca6-44b8-8a81-9dd67e6b8775"
	const second = "df605726-404d-40e0-b19c-9f077fd1e618"
	submit := func(attempt, answer string, status int) []byte {
		payload, _ := json.Marshal(map[string]string{"questionId": "se-1-1", "answer": answer, "attemptId": attempt})
		return request(t, srv, "POST", "/api/check", string(payload), originToken, clientIP, status)
	}
	// Drop the first response. A different device meanwhile answers incorrectly.
	submit(id, model, 200)
	submit(second, "Wrong.", 200)
	var replay struct {
		Correct, Replayed bool
		Method            string
		History           store.History
	}
	// Even a retry with edited answer text returns the original verdict.
	data := submit(id, "Wrong.", 200)
	if err := json.Unmarshal(data, &replay); err != nil || !replay.Replayed || !replay.Correct || replay.Method != "exact" || replay.History.Last || replay.History.Correct != 1 {
		t.Fatal(string(data), err)
	}
	attempts := 0
	for _, count := range replay.History.Daily {
		attempts += count
	}
	if attempts != 2 {
		t.Fatal("expected exactly two attempts", attempts)
	}

	// A new ID with the same text is independent. Expiring the old receipt
	// must not delete the actual progress or touch other live receipts.
	if _, err := db.Exec(`UPDATE question_attempts SET created_at=UTC_TIMESTAMP(6)-INTERVAL 9 DAY
      WHERE user_id=CAST(CAST(? AS CHAR) AS UNSIGNED) AND attempt_id=UNHEX(REPLACE(?, '-', ''))`, testSub, id); err != nil {
		t.Fatal(err)
	}
	submit("9f8acb63-0806-4afb-b2e1-77fbba0bcc42", model, 200)
	s := store.New(db)
	if _, err := s.Replay(t.Context(), testSub, "se-1-1", id); err != sql.ErrNoRows {
		t.Fatal("expected stale receipt to be pruned", err)
	}
	recorded, err := s.Replay(t.Context(), testSub, "se-1-1", second)
	if err != nil || !recorded.Replayed || recorded.Correct || !recorded.History.Last || recorded.History.Correct != 2 {
		t.Fatal(recorded, err)
	}
}
