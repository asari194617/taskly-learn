package identity

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

const (
	userJSON  = `{"sub":"42","name":"Student","email":"admin@example.test"}`
	tokenJSON = `{"access_token":"new-access","refresh_token":"new-refresh","scope":"taskly:login","token_type":"Bearer","expires_in":900}`
)

type transport func(*http.Request) (*http.Response, error)

func (fn transport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

func (s *Service) mock(t *testing.T, handler http.HandlerFunc) {
	s.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Scheme+"://"+r.URL.Host != issuer || r.URL.RawQuery != "" {
			t.Error("unexpected endpoint")
		}
		if r.Method == "POST" && (r.ParseForm() != nil || r.PostForm.Get("client_id") != clientID || r.PostForm.Has("client_secret") || r.Header.Get("Authorization") != "") {
			t.Error("invalid public client request")
		}
		w := httptest.NewRecorder()
		handler(w, r)
		return w.Result(), nil
	})
}

func setupEnv(t *testing.T) {
	t.Helper()
	t.Setenv("APP_ENV", "test")
	t.Setenv("LEARN_ADMIN_EMAIL", "admin@example.test")
	t.Setenv("LEARN_ADMIN_SUB", "")
	t.Setenv("LEARN_SESSION_KEY", strings.Repeat("ab", 32))
}

func newService(t *testing.T, db *sql.DB) *Service {
	t.Helper()
	setupEnv(t)
	s, err := New(db, nil)
	if err != nil {
		t.Fatal(err)
	}
	s.mock(t, func(w http.ResponseWriter, r *http.Request) { t.Error("unexpected auth call"); w.WriteHeader(500) })
	return s
}

func withDB(t *testing.T) (*Service, sqlmock.Sqlmock) {
	db, m, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := m.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		_ = db.Close()
	})
	return newService(t, db), m
}

func TestProductionRequiresPinnedAdmin(t *testing.T) {
	setupEnv(t)
	t.Setenv("APP_ENV", "production")
	for _, sub := range []string{"", " ", "0", "007", "-1", "18446744073709551616"} {
		t.Setenv("LEARN_ADMIN_SUB", sub)
		if _, err := New(nil, nil); err == nil || !strings.Contains(err.Error(), "LEARN_ADMIN_SUB") {
			t.Errorf("accepted invalid administrator subject %q", sub)
		}
	}
	t.Setenv("LEARN_ADMIN_SUB", "42")
	if s, err := New(nil, nil); err != nil || s.adminSub != "42" {
		t.Fatal("expected valid production configuration")
	}
	t.Setenv("APP_ENV", "qa")
	t.Setenv("LEARN_ADMIN_SUB", "")
	if _, err := New(nil, nil); err != nil {
		t.Fatalf("subject should be optional outside production: %v", err)
	}
}

func TestConfig(t *testing.T) {
	for _, tc := range []struct{ key, value string }{
		{"LEARN_SESSION_KEY", ""}, {"LEARN_SESSION_KEY", strings.Repeat("z", 64)},
		{"LEARN_ADMIN_EMAIL", ""}, {"LEARN_ADMIN_EMAIL", "Name <admin@example.test>"},
		{"LEARN_ADMIN_SUB", "00"}, {"LEARN_ADMIN_SUB", "18446744073709551616"},
	} {
		setupEnv(t)
		t.Setenv(tc.key, tc.value)
		if _, err := New(nil, nil); err == nil {
			t.Error("accepted invalid config")
		}
	}
}

func run(t *testing.T, s *Service, method, path string, cookies ...*http.Cookie) *http.Response {
	t.Helper()
	r := httptest.NewRequest(method, path, nil)
	for _, c := range cookies {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Referrer-Policy") != "no-referrer" || w.Body.Len() != 0 {
		t.Fatal("unsafe callback response")
	}
	return w.Result()
}

func start(t *testing.T, s *Service, path string, previous ...*http.Cookie) (*http.Cookie, url.Values) {
	t.Helper()
	resp := run(t, s, "GET", path, previous...)
	dest, err := resp.Location()
	if err != nil || resp.StatusCode != 303 || dest.Scheme+"://"+dest.Host+dest.Path != issuer+"/oauth/authorize" {
		t.Fatal("invalid authorization redirect")
	}
	q := dest.Query()
	if q.Get("response_type") != "code" || q.Get("scope") != scope || q.Get("client_id") != clientID || q.Get("redirect_uri") != callbackURL || q.Get("code_challenge_method") != "S256" || len(q.Get("state")) != 43 || q.Has("code_verifier") {
		t.Fatal("invalid OAuth parameters")
	}
	c := resp.Cookies()[0]
	if c.Name != flowCookie || c.Domain != "" || !c.Secure || !c.HttpOnly || c.Path != "/" || c.SameSite != http.SameSiteLaxMode || c.MaxAge != 600 || strings.Contains(c.Value, q.Get("state")) {
		t.Fatal("invalid flow cookie")
	}
	return c, q
}

func callback(state string) string {
	return "/auth/callback?" + url.Values{"state": {state}, "iss": {issuer}, "code": {"test-code"}}.Encode()
}

func failureReporter(t *testing.T, want int) func(error) {
	t.Helper()
	got := 0
	t.Cleanup(func() {
		if got != want {
			t.Errorf("reported %d failures, want %d", got, want)
		}
	})
	return func(err error) {
		got++
		if err.Error() != "identity_failed" {
			t.Error("unexpected failure classification")
		}
	}
}

func TestInvalidCallbacks(t *testing.T) {
	s := newService(t, nil)
	s.reportFailure = failureReporter(t, 0)
	c, q := start(t, s, "/auth/start?returnTo=admin")
	valid := callback(q.Get("state"))
	changed := *c
	changed.Value = "x" + changed.Value
	expired := flow{State: q.Get("state"), Expiry: time.Now().Unix()}
	old := *c
	old.Value = base64.RawURLEncoding.EncodeToString(s.seal(expired, []byte(flowCookie)))
	for _, tc := range []struct {
		path    string
		cookies []*http.Cookie
	}{
		{valid, nil}, {valid, []*http.Cookie{c, c}}, {valid, []*http.Cookie{&changed}}, {valid, []*http.Cookie{&old}},
		{callback("other"), []*http.Cookie{c}}, {valid + "&state=again", []*http.Cookie{c}}, {valid + "&code=again", []*http.Cookie{c}},
		{valid + "&error=denied", []*http.Cookie{c}}, {strings.Replace(valid, "test-code", "", 1), []*http.Cookie{c}},
		{strings.Replace(valid, "test-code", strings.Repeat("a", 2049), 1), []*http.Cookie{c}}, {strings.Replace(valid, "taskly-auth-api", "example", 1), []*http.Cookie{c}},
	} {
		resp := run(t, s, "GET", tc.path, tc.cookies...)
		if resp.Header.Get("Location") != loginError {
			t.Error("invalid flow accepted")
		}
	}
}

func TestMethods(t *testing.T) {
	s := newService(t, nil)
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{"POST", "/auth/start", 405}, {"POST", "/auth/callback", 405}, {"GET", "/auth/logout", 405}, {"GET", "/auth/other", 404}, {"POST", "/auth/logout", 303},
	} {
		if resp := run(t, s, tc.method, tc.path); resp.StatusCode != tc.status {
			t.Errorf("status %d", resp.StatusCode)
		}
	}
}

func TestLogin(t *testing.T) {
	for _, tc := range []struct {
		name, path, dest string
		saveErr          bool
		failures         int
	}{
		{"normal", "/auth/start", "/", false, 0}, {"open redirect", "/auth/start?returnTo=//outside.test", "/", false, 0},
		{"restart", "/auth/start?returnTo=admin", "/admin", false, 0}, {"insert failed", "/auth/start", loginError, true, 1},
		{"cleanup failed", "/auth/start", "/", false, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m := withDB(t)
			s.reportFailure = failureReporter(t, tc.failures)
			c, q := start(t, s, tc.path)
			oldState := q.Get("state")
			c, q = start(t, s, "/auth/start?restart=1", c)
			if q.Get("state") == oldState {
				t.Error("state reused")
			}
			revoked := false
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/oauth/token":
					v := r.PostForm.Get("code_verifier")
					hash := sha256.Sum256([]byte(v))
					if len(v) != 43 || q.Get("code_challenge") != base64.RawURLEncoding.EncodeToString(hash[:]) || r.PostForm.Get("code") != "test-code" || r.PostForm.Get("redirect_uri") != callbackURL || r.PostForm.Get("grant_type") != "authorization_code" {
						t.Error("invalid PKCE exchange")
					}
					_, _ = io.WriteString(w, tokenJSON)
				case "/oauth/userinfo":
					if r.Header.Get("Authorization") != "Bearer new-access" {
						t.Error("wrong access token")
					}
					_, _ = io.WriteString(w, userJSON)
				case "/oauth/revoke":
					revoked = r.PostForm.Get("token") == "new-refresh"
				default:
					t.Error("wrong path")
				}
			})
			insert := m.ExpectExec("INSERT INTO learn_sessions")
			if tc.saveErr {
				insert.WillReturnError(errors.New("database unavailable"))
			} else {
				insert.WillReturnResult(sqlmock.NewResult(0, 1))
				cleanup := m.ExpectExec("DELETE FROM learn_sessions WHERE expires_at")
				if tc.name == "cleanup failed" {
					cleanup.WillReturnError(errors.New("private failure"))
				} else {
					cleanup.WillReturnResult(sqlmock.NewResult(0, 0))
				}
			}
			resp := run(t, s, "GET", callback(q.Get("state")), c)
			if resp.Header.Get("Location") != tc.dest || revoked != tc.saveErr || resp.Cookies()[0].MaxAge != -1 {
				t.Fatal("login outcome")
			}
			if tc.saveErr {
				return
			}
			session := resp.Cookies()[1]
			if session.Name != sessionCookie || session.Domain != "learn.taskly.iy0306.com" || !session.Secure || !session.HttpOnly || session.Path != "/" || session.SameSite != http.SameSiteLaxMode || session.MaxAge != 2592000 || len(session.Value) != 43 {
				t.Fatal("invalid session cookie")
			}
		})
	}
}

func TestUpstreamValidation(t *testing.T) {
	for _, tc := range []struct {
		path   string
		status int
		data   string
		want   error
	}{
		{"/oauth/token", 200, "{}", errUnavailable},
		{"/oauth/token", 400, `{"error":"invalid_grant"}`, ErrUnauthorized},
		{"/oauth/token", 200, strings.Replace(tokenJSON, "taskly:login", "other", 1), errUnavailable},
		{"/oauth/userinfo", 401, "", ErrUnauthorized}, {"/oauth/userinfo", 403, "", ErrUnauthorized},
		{"/oauth/userinfo", 500, "private", errUnavailable}, {"/oauth/userinfo", 200, "{", errUnavailable},
		{"/oauth/userinfo", 200, `{"sub":"0","email":"admin@example.test"}`, errUnavailable},
		{"/oauth/userinfo", 200, strings.Repeat("x", 16385), errUnavailable},
		{"/oauth/userinfo", 302, "redirect", errUnavailable},
	} {
		s := newService(t, nil)
		s.mock(t, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Location", "https://outside.test/")
			w.WriteHeader(tc.status)
			_, _ = io.WriteString(w, tc.data)
		})
		var err error
		if tc.path == "/oauth/token" {
			_, err = s.exchange(t.Context(), url.Values{})
		} else {
			_, err = s.userinfo(t.Context(), "secret")
		}
		if err != tc.want {
			t.Errorf("status %d: %v", tc.status, err)
		}
	}
	s := newService(t, nil)
	s.client.Transport = transport(func(*http.Request) (*http.Response, error) { return nil, errors.New("private") })
	if _, err := s.userinfo(t.Context(), "secret"); err != errUnavailable {
		t.Error(err)
	}
}

func TestCallbackFailures(t *testing.T) {
	for _, tc := range []struct {
		name                string
		token, info, revoke int
		failures            int
	}{
		{"invalid grant", 400, 0, 0, 0},
		{"exchange outage", 503, 0, 0, 1},
		{"access denied", 200, 401, 204, 0},
		{"userinfo outage", 200, 503, 204, 1},
		{"userinfo and revocation failed", 200, 503, 503, 1},
		{"revocation failed after denial", 200, 403, 503, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setupEnv(t)
			s, err := New(nil, failureReporter(t, tc.failures))
			if err != nil {
				t.Fatal(err)
			}
			c, q := start(t, s, "/auth/start")
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/oauth/token":
					w.WriteHeader(tc.token)
					if tc.token == 400 {
						_, _ = io.WriteString(w, `{"error":"invalid_grant"}`)
					} else {
						_, _ = io.WriteString(w, tokenJSON)
					}
				case "/oauth/userinfo":
					w.WriteHeader(tc.info)
					_, _ = io.WriteString(w, "private userinfo")
				case "/oauth/revoke":
					w.WriteHeader(tc.revoke)
				default:
					t.Error("unexpected request")
				}
			})
			resp := run(t, s, "GET", callback(q.Get("state")), c)
			if resp.StatusCode != 303 || resp.Header.Get("Location") != loginError || resp.Cookies()[0].MaxAge != -1 {
				t.Error("unexpected failure response")
			}
		})
	}
}

func TestCanceledCallback(t *testing.T) {
	s := newService(t, nil)
	s.reportFailure = failureReporter(t, 0)
	c, q := start(t, s, "/auth/start")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s.client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		cancel()
		return nil, r.Context().Err()
	})
	r := httptest.NewRequestWithContext(ctx, "GET", callback(q.Get("state")), nil)
	r.AddCookie(c)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 303 || w.Header().Get("Location") != loginError {
		t.Error("unexpected failure response")
	}
}

func TestLogoutFailures(t *testing.T) {
	for _, tc := range []struct {
		name, dest       string
		revoke, failures int
	}{
		{"ok", "/login", 204, 0},
		{"revoke failed", "/login", 503, 1},
		{"delete failed", loginError, 0, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m := withDB(t)
			s.reportFailure = failureReporter(t, tc.failures)
			r := withSession()
			id := sessionID(r)
			remove := m.ExpectQuery("DELETE FROM learn_sessions .* RETURNING encrypted_tokens").WithArgs(id)
			if tc.revoke == 0 {
				remove.WillReturnError(errors.New("private database failure"))
			} else {
				remove.WillReturnRows(sessionRows(s.seal(credentials{Refresh: "secret"}, id)))
				s.mock(t, func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path != "/oauth/revoke" {
						t.Error("unexpected request")
					}
					w.WriteHeader(tc.revoke)
				})
			}
			resp := run(t, s, "POST", "/auth/logout", r.Cookies()...)
			if resp.StatusCode != 303 || resp.Header.Get("Location") != tc.dest || resp.Cookies()[1].MaxAge != -1 {
				t.Error("unexpected logout response")
			}
		})
	}
}
