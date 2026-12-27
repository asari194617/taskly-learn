package integration

import (
	"context"
	"database/sql"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/asari194617/taskly-learn/internal/api"
	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/identity"
	"github.com/asari194617/taskly-learn/internal/store"
	"github.com/go-sql-driver/mysql"
)

// browserAuth is linked only into the test binary. Playwright supplies synthetic
// subjects and roles. No real identity provider, browser session or AI key is used.
type browserAuth struct{}

func (browserAuth) Identity(_ context.Context, r *http.Request) (identity.User, error) {
	cookie, err := r.Cookie("learn_test_session")
	if err != nil {
		return identity.User{}, identity.ErrUnauthorized
	}
	role, sub, _ := strings.Cut(cookie.Value, ".")
	id, err := strconv.ParseUint(sub, 10, 64)
	if err != nil || id == 0 || (role != "admin" && role != "learner") {
		return identity.User{}, identity.ErrUnauthorized
	}
	return identity.User{Sub: sub, Name: "テストユーザー", Admin: role == "admin"}, nil
}

func (browserAuth) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	session := http.Cookie{Name: "learn_test_session", Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode}
	switch r.URL.Path {
	case "/auth/start":
		// The fixture preselects a separate test account at the fake provider.
		account, err := r.Cookie("learn_test_account")
		if err != nil {
			http.Redirect(w, r, "/login?error=auth", http.StatusSeeOther)
			return
		}
		session.Value = account.Value
		http.SetCookie(w, &session)
		target := "/"
		if r.URL.Query().Get("returnTo") == "admin" {
			target = "/admin"
		}
		http.Redirect(w, r, target, http.StatusSeeOther)
	case "/auth/logout":
		session.MaxAge = -1
		http.SetCookie(w, &session)
		http.Redirect(w, r, "/login", http.StatusSeeOther)
	default:
		http.NotFound(w, r)
	}
}

// TestBrowserServer runs only under Playwright, against an isolated local database.
func TestBrowserServer(t *testing.T) {
	if os.Getenv("LEARN_BROWSER_TEST") != "1" {
		t.Skip("started only by Playwright")
	}
	token := os.Getenv("LEARN_ORIGIN_TOKEN")
	if len(token) < 32 {
		t.Fatal("missing Playwright origin token")
	}
	dsn := os.Getenv("DATABASE_DSN")
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil || cfg.Net != "tcp" || cfg.DBName == "" {
		t.Fatal("expected a local test DATABASE_DSN")
	}
	host, _, err := net.SplitHostPort(cfg.Addr)
	if err != nil || (!net.ParseIP(host).IsLoopback() && host != "localhost") {
		t.Fatal("browser tests require loopback MariaDB")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("cannot open test database")
	}
	defer db.Close()
	handler := api.New(store.New(db), grading.New("", ""), discardMetrics{}, token, browserAuth{})
	server := http.Server{Addr: "127.0.0.1:3473", Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	t.Fatal(server.ListenAndServe())
}
