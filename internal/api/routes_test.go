package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/identity"
	"github.com/asari194617/taskly-learn/internal/store"
)

const testOrigin = "test-origin"

type testAuth struct {
	user identity.User
	err  error
}

var (
	learner       = testAuth{user: identity.User{Sub: "101", Name: "Learner"}}
	administrator = testAuth{user: identity.User{Sub: "101", Name: "Admin account", Admin: true}}
)

func (a testAuth) Identity(context.Context, *http.Request) (identity.User, error) {
	return a.user, a.err
}
func (a testAuth) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Location", r.URL.Path)
	w.WriteHeader(http.StatusSeeOther)
}

func TestProtectedRoutes(t *testing.T) {
	for _, auth := range []Authenticator{nil, testAuth{}, testAuth{err: identity.ErrUnauthorized}} {
		h := New(nil, nil, &recorder{}, testOrigin, auth)
		for _, path := range []string{"/api/admin", "/api/catalog", "/api/overview", "/auth/session", "/api/check"} {
			r := request(routes[path].method, path, sample)
			r.Header.Set("Authorization", "Bearer obsolete")
			if w := serve(h, r); w.Code != 401 {
				t.Errorf("%s accepted unsigned request: %d", path, w.Code)
			}
		}
	}
	for path, route := range routes {
		if path == "/healthz" {
			continue
		}
		for _, token := range []string{"", testOrigin} {
			r := request(route.method, path, sample)
			r.Header.Del("X-Learn-Token")
			h := New(nil, nil, &recorder{}, token, administrator)
			if w := serve(h, r); w.Code != 403 {
				t.Errorf("%s allowed missing origin token", path)
			}
		}
	}
	h := New(nil, nil, &recorder{}, testOrigin, learner)
	if w := serve(h, request("GET", "/api/admin", "")); w.Code != 403 {
		t.Fatal(w.Code)
	}
	h = New(nil, nil, &recorder{}, testOrigin, testAuth{err: errors.New("private failure")})
	if w := serve(h, request("GET", "/auth/session", "")); w.Code != 503 || strings.Contains(w.Body.String(), "private") {
		t.Fatal(w.Code)
	}
}

func TestSessionAndAuthFlow(t *testing.T) {
	h := New(nil, nil, &recorder{}, testOrigin, administrator)
	w := serve(h, request("GET", "/auth/session", ""))
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"admin":true}` {
		t.Fatal(w.Code, w.Body)
	}
	for _, path := range []string{"/auth/start", "/auth/callback", "/auth/logout"} {
		method := "GET"
		if path == "/auth/logout" {
			method = "POST"
		}
		w := serve(h, request(method, path, ""))
		if w.Code != 303 || w.Header().Get("Location") != path {
			t.Errorf("did not delegate %s", path)
		}
	}
	for _, path := range []string{"/api/check", "/auth/logout"} {
		for _, origins := range [][]string{nil, {"https://example.org"}, {appOrigin, appOrigin}} {
			r := request("POST", path, sample)
			r.Header["Origin"] = origins
			if w := serve(h, r); w.Code != 403 {
				t.Errorf("%s accepted invalid origin", path)
			}
		}
	}
}

func TestAccountBindingAndProgress(t *testing.T) {
	repo := &memoryRepo{}
	h := New(repo, grading.New("", ""), &recorder{}, testOrigin, learner)
	for _, accounts := range [][]string{nil, {"99"}, {"101", "101"}} {
		r := request("POST", "/api/check", sample)
		r.Header["X-Learn-Account"] = accounts
		if w := serve(h, r); w.Code != 401 || repo.id != "" || repo.records != 0 {
			t.Fatal("graded after session change")
		}
	}
	w := serve(h, request("GET", "/api/catalog", ""))
	var data catalogResponse
	if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil || data.Account.ID != "101" || data.Account.Name != "Learner" || data.Account.Admin || data.Progress == nil || repo.lastSub != "101" {
		t.Fatal(err, w.Body)
	}
	w = serve(h, request("POST", "/api/check", sample))
	var got result
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || !got.History.Last || got.History.Daily[repo.recordedDay] != 1 || repo.lastSub != "101" {
		t.Fatal(err, w.Body)
	}
	if repo.records != 1 {
		t.Fatal("unexpected number of records")
	}
}

func TestOverviewUsesTheAuthenticatedLearnerAndDoesNotReadTheCatalog(t *testing.T) {
	const questionID = "se-1-1"
	repo := &memoryRepo{progress: store.Progress{questionID: {Last: true, Correct: 1, Daily: map[int]int{20814: 2}}}}
	metrics := &recorder{}
	h := New(repo, nil, metrics, testOrigin, learner)
	r := request("GET", "/api/overview", "")
	r.Header.Set("X-Learn-Account", "other")
	w := serve(h, r)
	var data struct {
		Account  account        `json:"account"`
		Progress store.Progress `json:"progress"`
		Subjects []struct {
			ID    string `json:"id"`
			Units []struct {
				ID        string           `json:"id"`
				Questions []map[string]any `json:"questions"`
			} `json:"units"`
		} `json:"subjects"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil || w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("overview response = %d, %v, %s, %v", w.Code, w.Header(), w.Body, err)
	}
	if data.Account != (account{ID: "101", Name: "Learner"}) || repo.lastSub != "101" ||
		repo.catalogReads != 0 || data.Progress[questionID].Daily[20814] != 2 {
		t.Fatalf("unexpected account or material read in overview: %+v, reads = %d", data, repo.catalogReads)
	}
	if len(data.Subjects) != 1 || data.Subjects[0].ID != "science-english" || len(data.Subjects[0].Units) != 1 {
		t.Fatalf("overview subjects = %+v", data.Subjects)
	}
	unit := data.Subjects[0].Units[0]
	if unit.ID != "se-1" || len(unit.Questions) != 1 {
		t.Fatalf("overview unit = %+v", unit)
	}
	question := unit.Questions[0]
	if len(question) != 2 || question["id"] != questionID || question["required"] != true ||
		len(metrics.events) != 1 || metrics.events[0] != "http.overview.ok" {
		t.Fatalf("overview question = %+v, metrics = %v", question, metrics.events)
	}
}

func TestPersistenceErrors(t *testing.T) {
	sensitive := errors.New("private failure")
	repo := &memoryRepo{progressErr: sensitive, recordErr: sensitive}
	h := New(repo, grading.New("", ""), &recorder{}, testOrigin, learner)
	for _, r := range []*http.Request{request("POST", "/api/check", sample), request("GET", "/api/catalog", ""), request("GET", "/api/overview", "")} {
		w := serve(h, r)
		if w.Code != 503 || strings.TrimSpace(w.Body.String()) != `{"error":"progress_unavailable"}` {
			t.Fatal(w.Code, w.Body)
		}
	}
}

func TestReadiness(t *testing.T) {
	for _, tc := range []struct {
		repo *memoryRepo
		code int
	}{
		{&memoryRepo{}, 200}, {&memoryRepo{emptyCatalog: true}, 503}, {&memoryRepo{dbErr: errors.New("secret")}, 503},
	} {
		h := New(tc.repo, nil, &recorder{}, testOrigin, nil)
		w := serve(h, request("GET", "/internal/ready", ""))
		if w.Code != tc.code || (tc.code == 200 && strings.TrimSpace(w.Body.String()) != `{"status":"ok"}`) {
			t.Error(w.Code, w.Body)
		}
	}
}

func TestJSTMidnight(t *testing.T) {
	midnight := time.Date(1970, 1, 1, 15, 0, 0, 0, time.UTC)
	if jstDay(midnight) != 1 || jstDay(midnight.Add(-time.Nanosecond)) != 0 {
		t.Fatal("incorrect JST epoch day")
	}
}

type redirectAuth struct {
	testAuth
	dest   string
	status int
}

func (a redirectAuth) ServeHTTP(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Location", a.dest)
	w.WriteHeader(a.status)
}

func TestAuthFlowMetrics(t *testing.T) {
	for _, tc := range []struct {
		route, dest string
		status      int
		outcome     string
	}{
		{"start", "https://taskly-auth-api.iy0306.com/oauth/authorize?state=test", 303, "ok"},
		{"start", "https://example.org/oauth/authorize?state=test", 303, "error"},
		{"callback", "/", 303, "ok"}, {"callback", "/admin", 303, "ok"},
		{"callback", "/login?error=auth", 303, "error"}, {"callback", "/", 500, "error"},
		{"logout", "/login", 303, "ok"}, {"logout", "/login?error=auth", 303, "error"},
	} {
		m := &recorder{}
		h := New(nil, nil, m, testOrigin, redirectAuth{dest: tc.dest, status: tc.status})
		path := "/auth/" + tc.route
		w := serve(h, request(routes[path].method, path, ""))
		if w.Code != tc.status || w.Header().Get("Location") != tc.dest || len(m.events) != 1 || m.events[0] != "http."+tc.route+"."+tc.outcome {
			t.Errorf("unexpected response or event for %+v: %v", tc, m.events)
		}
	}
}
