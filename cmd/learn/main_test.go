package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

func setup(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"COHERE_API_KEY", "DEEPINFRA_API_KEY", "OPENAI_API_KEY", "SENTRY_DSN", "DD_DOGSTATSD_URL", "DISCORD_WEBHOOK_URL",
		"APP_ENV", "LEARN_REVISION",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("LEARN_ORIGIN_TOKEN", "test-only-origin")
	t.Setenv("LEARN_SESSION_KEY", strings.Repeat("ba", 32))
	t.Setenv("LEARN_ADMIN_EMAIL", "test-admin@example.test")
	t.Setenv("LEARN_ADMIN_SUB", "42")
	t.Setenv("DATABASE_DSN", "user:private@tcp(127.0.0.1:3306)/learn")
	t.Setenv("LISTEN_ADDR", "127.0.0.1:0")
}

func TestInvalidConfiguration(t *testing.T) {
	for _, tc := range []struct {
		key, value, variable string
	}{
		{"APP_ENV", "private", "APP_ENV"},
		{"LEARN_ORIGIN_TOKEN", "", "LEARN_ORIGIN_TOKEN"},
		{"LEARN_ADMIN_EMAIL", "not a private mailbox", "LEARN_ADMIN_EMAIL"},
		{"LEARN_ADMIN_SUB", "private", "LEARN_ADMIN_SUB"},
		{"LEARN_SESSION_KEY", strings.Repeat("a", 63), "LEARN_SESSION_KEY"},
		{"LEARN_SESSION_KEY", "private", "LEARN_SESSION_KEY"},
		{"LEARN_ORIGIN_TOKEN", "   ", "LEARN_ORIGIN_TOKEN"},
		{"LEARN_ORIGIN_TOKEN", "private\ninvalid", "LEARN_ORIGIN_TOKEN"},
		{"DATABASE_DSN", "", "DATABASE_DSN"},
		{"DATABASE_DSN", "private", "DATABASE_DSN"},
		{"DATABASE_DSN", "user:private@tcp(localhost:3306)/", "DATABASE_DSN"},
		{"LISTEN_ADDR", "private", "LISTEN_ADDR"},
		{"DISCORD_WEBHOOK_URL", "https://invalid.example/private", "DISCORD_WEBHOOK_URL"},
	} {
		t.Run(tc.key, func(t *testing.T) {
			setup(t)
			t.Setenv("APP_ENV", "production")
			t.Setenv("LEARN_ORIGIN_TOKEN", "private")
			t.Setenv(tc.key, tc.value)
			ctx, cancel := context.WithTimeout(t.Context(), time.Second)
			defer cancel()
			err := run(ctx)
			if err == nil || !strings.Contains(err.Error(), tc.variable) || strings.Contains(err.Error(), "private") {
				t.Fatalf("expected a redacted configuration error for %s, got %v", tc.key, err)
			}
		})
	}
}

func TestStartupAndShutdown(t *testing.T) {
	for _, env := range []string{"", "development", "test", "qa", "staging", "production"} {
		t.Run(env, func(t *testing.T) {
			setup(t)
			t.Setenv("APP_ENV", env)
			if env == "production" || env == "staging" || env == "qa" {
				t.Setenv("LEARN_ORIGIN_TOKEN", "private")
			}
			ctx, cancel := context.WithCancel(t.Context())
			cancel()
			if err := run(ctx); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func listen(t *testing.T) net.Listener {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	return l
}

func TestServeFailure(t *testing.T) {
	l := listen(t)
	l.Close()
	if err := serve(t.Context(), l, http.NotFoundHandler()); err == nil {
		t.Fatal("closed listener accepted")
	}
}

type drainListener struct {
	net.Listener
	closing chan struct{}
}

func (l drainListener) Close() error {
	close(l.closing)
	return l.Listener.Close()
}

func TestShutdownFinishesActiveRequests(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	l := drainListener{listen(t), make(chan struct{})}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Request shutdown mid-response and wait for the listener to stop.
		cancel()
		select {
		case <-l.closing:
			io.WriteString(w, "complete")
		case <-r.Context().Done():
		}
	})
	done := make(chan error, 1)
	go func() { done <- serve(ctx, l, handler) }()
	client := http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get("http://" + l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil || string(body) != "complete" {
		t.Fatalf("interrupted response %q, %v", body, err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
