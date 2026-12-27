package identity

import (
	"bytes"
	"database/sql"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	_ "github.com/go-sql-driver/mysql"
)

// Exercise real MariaDB row locks and DELETE RETURNING while using a local
// transport for the issuer. No test credentials leave this process.
func TestIntegrationSessionLifecycle(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN is not configured")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("database configuration")
	}
	defer db.Close()
	s := newService(t, db)
	var refreshes, revokes atomic.Int32
	s.mock(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/token":
			if r.PostForm.Get("grant_type") == "refresh_token" {
				refreshes.Add(1)
				if r.PostForm.Get("refresh_token") != "new-refresh" {
					t.Error("wrong refresh token")
				}
				_, _ = io.WriteString(w, `{"access_token":"rotated-access","refresh_token":"rotated-refresh","scope":"taskly:login","token_type":"Bearer","expires_in":900}`)
			} else {
				_, _ = io.WriteString(w, tokenJSON)
			}
		case "/oauth/userinfo":
			_, _ = io.WriteString(w, userJSON)
		case "/oauth/revoke":
			if r.PostForm.Get("token") != "rotated-refresh" {
				t.Error("revoked stale token")
			}
			revokes.Add(1)
		default:
			t.Error("unexpected upstream call")
		}
	})
	c, q := start(t, s, "/auth/start?returnTo=admin")
	result := run(t, s, "GET", callback(q.Get("state")), c)
	if result.Header.Get("Location") != "/admin" || len(result.Cookies()) != 2 {
		t.Fatal("login failed")
	}
	session := result.Cookies()[1]
	r := httptest.NewRequest("GET", "/api/me", nil)
	r.AddCookie(session)
	id := sessionID(r)
	defer db.Exec("DELETE FROM learn_sessions WHERE id_hash=?", id)
	var encrypted []byte
	if err := db.QueryRow(sessionQuery, id).Scan(&encrypted); err != nil {
		t.Fatal(err)
	}
	var stored credentials
	if bytes.Contains(encrypted, []byte("new-refresh")) || !s.open(encrypted, id, &stored) || stored.Sub != "42" {
		t.Fatal("incorrect stored credentials")
	}
	stored.Expires = time.Now().Unix()
	if _, err := db.Exec("UPDATE learn_sessions SET encrypted_tokens=? WHERE id_hash=?", s.seal(stored, id), id); err != nil {
		t.Fatal(err)
	}
	results := make(chan bool, 8)
	for range 8 {
		go func() {
			u, err := s.Identity(t.Context(), r.Clone(t.Context()))
			results <- err == nil && u.Sub == "42" && u.Admin
		}()
	}
	for range 8 {
		if !<-results {
			t.Error("could not identify user")
		}
	}
	if refreshes.Load() != 1 {
		t.Errorf("expected exactly one refresh, got %d", refreshes.Load())
	}
	logout := run(t, s, "POST", "/auth/logout", session)
	if logout.Header.Get("Location") != "/login" || logout.Cookies()[1].MaxAge != -1 || revokes.Load() != 1 {
		t.Fatal("logout failed")
	}
	if _, err := s.Identity(t.Context(), r); err != ErrUnauthorized {
		t.Error("logged-out session accepted")
	}
	if duplicate := run(t, s, "POST", "/auth/logout", session); duplicate.Header.Get("Location") != "/login" || revokes.Load() != 1 {
		t.Error("repeated logout failed")
	}
}

func TestIntegrationSessionInvalidation(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN is not configured")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("database configuration")
	}
	defer db.Close()
	s := newService(t, db)
	for _, tc := range []struct {
		name                            string
		accessLifetime, sessionLifetime time.Duration
		want                            error
		removed                         bool
	}{
		{"expired session", time.Minute, -time.Minute, ErrUnauthorized, false},
		{"invalid refresh grant", time.Second, time.Hour, ErrUnauthorized, true},
		{"user blocked", time.Minute, time.Hour, ErrUnauthorized, true},
		{"userinfo outage", time.Minute, time.Hour, errUnavailable, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/oauth/token":
					w.WriteHeader(400)
					_, _ = io.WriteString(w, `{"error":"invalid_grant"}`)
				case "/oauth/userinfo":
					if tc.name == "userinfo outage" {
						w.WriteHeader(503)
					} else {
						w.WriteHeader(401)
					}
				case "/oauth/revoke":
				default:
					t.Error("unexpected upstream call")
				}
			})
			r := withSession()
			id := sessionID(r)
			stored := credentials{Access: "test-access", Refresh: "test-refresh", Sub: "42", Expires: time.Now().Add(tc.accessLifetime).Unix()}
			_, err := db.Exec("INSERT INTO learn_sessions(id_hash,encrypted_tokens,expires_at) VALUES(?,?,?)", id, s.seal(stored, id), time.Now().UTC().Add(tc.sessionLifetime))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Exec("DELETE FROM learn_sessions WHERE id_hash=?", id)
			if _, err := s.Identity(t.Context(), r); err != tc.want {
				t.Errorf("got %v", err)
			}
			var rows int
			if err := db.QueryRow("SELECT COUNT(*) FROM learn_sessions WHERE id_hash=?", id).Scan(&rows); err != nil || (rows == 0) != tc.removed {
				t.Error("unexpected local invalidation")
			}
		})
	}
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{"GET", "/auth/callback?iss=wrong", 303}, {"GET", "/auth/logout", 405}, {"POST", "/auth/start", 405}, {"POST", "/auth/callback", 405}, {"GET", "/auth/unknown", 404},
	} {
		if res := run(t, s, tc.method, tc.path); res.StatusCode != tc.status {
			t.Error("unexpected authentication status")
		}
	}
}
