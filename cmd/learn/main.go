// Command learn serves the writing API behind the Taskly Learn Worker.
package main

import (
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/asari194617/taskly-learn/internal/api"
	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/identity"
	"github.com/asari194617/taskly-learn/internal/observe"
	"github.com/asari194617/taskly-learn/internal/store"
	"github.com/go-sql-driver/mysql"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		slog.Error("Taskly Learn API stopped", "error", err)
		os.Exit(1)
	}
}

// Only return fixed diagnostic messages. Driver and socket errors may contain
// connection strings or other configuration values.
func run(ctx context.Context) error {
	token := os.Getenv("LEARN_ORIGIN_TOKEN")
	switch os.Getenv("APP_ENV") {
	case "", "development", "test", "production", "qa", "staging":
		if strings.TrimSpace(token) == "" {
			return errors.New("LEARN_ORIGIN_TOKEN is required")
		}
	default:
		return errors.New("invalid APP_ENV")
	}
	if token != strings.TrimSpace(token) || strings.ContainsAny(token, "\r\n") {
		return errors.New("invalid LEARN_ORIGIN_TOKEN")
	}
	cfg, err := mysql.ParseDSN(os.Getenv("DATABASE_DSN"))
	if err != nil || cfg.DBName == "" {
		return errors.New("invalid DATABASE_DSN")
	}
	cfg.Logger = &mysql.NopLogger{}
	cfg.Timeout, cfg.ReadTimeout, cfg.WriteTimeout = 3*time.Second, 3*time.Second, 3*time.Second
	driver, err := mysql.NewConnector(cfg)
	if err != nil {
		return errors.New("invalid database configuration")
	}
	// /healthz checks readiness so a temporary MySQL outage does not
	// require restarting the API. Leave connections available for Atlas.
	db := sql.OpenDB(driver)
	defer db.Close()
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(3)
	db.SetConnMaxLifetime(4 * time.Minute)
	db.SetConnMaxIdleTime(time.Minute)

	metrics, err := observe.New()
	if err != nil {
		return err
	}
	defer metrics.Close()
	sessions, err := identity.New(db, metrics.Error)
	if err != nil {
		return err
	}
	repo := store.New(db)
	// identity.New has already validated the session key.
	serverSecret, _ := hex.DecodeString(os.Getenv("LEARN_SESSION_KEY"))
	grader := grading.NewCached(os.Getenv("SAKURA_AI_ENGINE_API_KEY"), os.Getenv("OPENAI_API_KEY"), repo, serverSecret)
	handler := api.New(repo, grader, metrics, token, sessions)
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return errors.New("cannot listen on LISTEN_ADDR")
	}
	return serve(ctx, listener, handler)
}

func serve(ctx context.Context, listener net.Listener, handler http.Handler) error {
	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout:       5 * time.Second,
		// Allow the bounded database lookup and grading request to complete.
		WriteTimeout:   25 * time.Second,
		IdleTimeout:    60 * time.Second,
		MaxHeaderBytes: 16 << 10,
	}
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(listener) }()
	select {
	case <-stopped:
		return errors.New("HTTP server failed")
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			server.Close()
			return errors.New("HTTP shutdown timed out")
		}
		<-stopped
		return nil
	}
}
