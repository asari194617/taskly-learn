package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/asari194617/taskly-learn/internal/identity"
	"github.com/asari194617/taskly-learn/internal/store"
)

var routes = map[string]struct{ name, method string }{
	"/healthz":        {"health", http.MethodGet},
	"/internal/ready": {"ready", http.MethodGet},
	"/api/catalog":    {"catalog", http.MethodGet},
	"/api/overview":   {"overview", http.MethodGet},
	"/api/admin":      {"admin", http.MethodGet},
	"/api/check":      {"check", http.MethodPost},
	"/auth/start":     {"start", http.MethodGet},
	"/auth/callback":  {"callback", http.MethodGet},
	"/auth/logout":    {"logout", http.MethodPost},
	"/auth/session":   {"session", http.MethodGet},
}

func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	start := time.Now()
	route, found := routes[r.URL.Path]
	if !found {
		failure(w, http.StatusNotFound, "not_found")
		return
	}
	ok := false
	defer func() {
		suffix := ".error"
		if ok {
			suffix = ".ok"
		}
		h.metrics.Record("http."+route.name+suffix, time.Since(start))
	}()
	if route.name != "health" {
		addr, valid := clientAddress(r, h.token)
		if !valid {
			failure(w, http.StatusForbidden, "forbidden")
			return
		}
		if !h.requests.allow(addr, start) {
			h.metrics.Record("http.rate_limited", time.Since(start))
			rateLimited(w)
			return
		}
	}
	if r.Method != route.method {
		w.Header().Set("Allow", route.method)
		failure(w, http.StatusMethodNotAllowed, "method_not_allowed")
		return
	}
	if r.Method == http.MethodPost && (len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != appOrigin) {
		failure(w, http.StatusForbidden, "forbidden")
		return
	}
	switch route.name {
	case "health", "ready":
		ok = h.probe(w, r, route.name == "ready")
		return
	}
	if h.auth == nil {
		failure(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	switch route.name {
	case "start", "callback", "logout":
		w.Header().Del("Content-Type")
		redirect := &authRedirect{ResponseWriter: w, route: route.name}
		h.auth.ServeHTTP(redirect, r)
		ok = redirect.ok
		return
	}
	ok = h.authenticated(w, r, route.name)
}

// Both successful and failed OAuth flows redirect. Only count the expected
// redirect for each step and never retain the authorization query or cookies.
type authRedirect struct {
	http.ResponseWriter
	route string
	ok    bool
}

func (w *authRedirect) WriteHeader(status int) {
	if status == http.StatusSeeOther {
		location := w.Header().Get("Location")
		switch w.route {
		case "start":
			w.ok = strings.HasPrefix(location, "https://taskly-auth-api.iy0306.com/oauth/authorize?")
		case "callback":
			w.ok = location == "/" || location == "/admin"
		case "logout":
			w.ok = location == "/login"
		}
	}
	w.ResponseWriter.WriteHeader(status)
}

func (h *handler) probe(w http.ResponseWriter, r *http.Request, ready bool) bool {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	if ready {
		catalog, err := h.repo.Catalog(ctx)
		if err != nil || len(catalog.Subjects) == 0 {
			h.reportFailure(r, "catalog_failed")
			return failure(w, http.StatusServiceUnavailable, "internal_error")
		}
	} else {
		if err := h.repo.Ping(ctx); err != nil {
			h.reportFailure(r, "health_failed")
			return failure(w, http.StatusServiceUnavailable, "internal_error")
		}
		if h.revision != "" {
			w.Header().Set("X-Learn-Revision", h.revision)
			// Candidate health must succeed before the host can finish the rollout.
			// Read at request time and only echo the configured revision.
			if h.deployedFile != "" {
				if data, err := os.ReadFile(h.deployedFile); err == nil && string(data) == h.revision+"\n" {
					w.Header().Set("X-Learn-Deployed-Revision", h.revision)
				}
			}
		}
	}
	return respond(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *handler) authenticated(w http.ResponseWriter, r *http.Request, route string) bool {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	user, err := h.auth.Identity(ctx, r)
	cancel()
	if err != nil && !errors.Is(err, identity.ErrUnauthorized) {
		h.reportFailure(r, "identity_failed")
		return failure(w, http.StatusServiceUnavailable, "auth_unavailable")
	}
	if err != nil || strings.TrimSpace(user.Sub) == "" {
		return failure(w, http.StatusUnauthorized, "unauthorized")
	}
	switch route {
	case "session":
		return respond(w, http.StatusOK, map[string]bool{"admin": user.Admin})
	case "check":
		// An old tab may still show another account's catalog after a login change.
		if len(r.Header.Values("X-Learn-Account")) != 1 || r.Header.Get("X-Learn-Account") != user.Sub {
			return failure(w, http.StatusUnauthorized, "unauthorized")
		}
		return h.check(w, r, user.Sub)
	case "admin":
		if !user.Admin {
			return failure(w, http.StatusForbidden, "forbidden")
		}
	}
	dbCtx, stop := context.WithTimeout(r.Context(), 3*time.Second)
	defer stop()
	var catalog store.Catalog
	var overview store.Overview
	if route == "overview" {
		overview, err = h.repo.Overview(dbCtx)
	} else {
		catalog, err = h.repo.Catalog(dbCtx)
	}
	if err != nil {
		h.reportFailure(r, "catalog_failed")
		return failure(w, http.StatusInternalServerError, "internal_error")
	}
	if route == "admin" {
		return respond(w, http.StatusOK, h.admin.report(h.revision, catalog))
	}
	progress, err := h.repo.Progress(dbCtx, user.Sub)
	if err != nil {
		h.reportFailure(r, "progress_failed")
		return failure(w, http.StatusServiceUnavailable, "progress_unavailable")
	}
	if progress == nil {
		progress = store.Progress{}
	}
	snapshot := learnerProgress{
		Account: account{ID: user.Sub, Name: user.Name, Admin: user.Admin}, Progress: progress,
	}
	if route == "overview" {
		return respond(w, http.StatusOK, overviewResponse{Overview: overview, learnerProgress: snapshot})
	}
	return respond(w, http.StatusOK, catalogResponse{Catalog: catalog, learnerProgress: snapshot})
}
