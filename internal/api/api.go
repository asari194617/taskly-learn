// Package api exposes the writing exercises without sending solutions until grading.
package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/store"
)

type Repository interface {
	Catalog(context.Context) (store.Catalog, error)
	Solution(context.Context, string) (store.Solution, error)
	Ping(context.Context) error
}

type Grader interface {
	Check(ctx context.Context, prompt, model string, alternatives []string, answer string) (correct bool, method string, err error)
}

type Metrics interface {
	Record(event string, duration time.Duration)
	Error(error)
}

type handler struct {
	repo     Repository
	grader   Grader
	metrics  Metrics
	token    string
	revision string
	requests limiter
	admin    *adminState
}

type result struct {
	Correct      bool     `json:"correct"`
	Method       string   `json:"method"`
	Model        string   `json:"model"`
	Alternatives []string `json:"alternatives"`
	Explanation  string   `json:"explanation"`
}

// New expects a nonempty origin token outside local development. Only authorized
// proxy requests may use CF-Connecting-IP for rate limiting.
func New(repo Repository, grader Grader, metrics Metrics, token string) http.Handler {
	return &handler{repo: repo, grader: grader, metrics: metrics, token: token, revision: os.Getenv("LEARN_REVISION"), admin: newAdminState(token)}
}

func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	start := time.Now()
	var route, method string
	switch r.URL.Path {
	case "/healthz":
		route, method = "health", http.MethodGet
	case "/api/catalog":
		route, method = "catalog", http.MethodGet
	case "/api/admin":
		if h.admin == nil {
			failure(w, http.StatusNotFound, "not_found")
			return
		}
		route, method = "admin", http.MethodGet
	case "/api/check":
		route, method = "check", http.MethodPost
	default:
		failure(w, http.StatusNotFound, "not_found")
		return
	}

	ok := false
	defer func() {
		suffix := ".error"
		if ok {
			suffix = ".ok"
		}
		h.metrics.Record("http."+route+suffix, time.Since(start))
	}()
	if r.Method != method {
		w.Header().Set("Allow", method)
		failure(w, http.StatusMethodNotAllowed, "method_not_allowed")
		return
	}
	if route != "health" {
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
	if route == "admin" && !h.admin.authorized(r) {
		w.Header().Set("WWW-Authenticate", "Bearer")
		failure(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if route == "check" {
		ok = h.check(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	if route == "health" {
		if err := h.repo.Ping(ctx); err != nil {
			h.metrics.Error(errors.New("health_failed"))
			failure(w, http.StatusServiceUnavailable, "internal_error")
			return
		}
		if h.revision != "" {
			w.Header().Set("X-Learn-Revision", h.revision)
		}
		ok = respond(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}
	catalog, err := h.repo.Catalog(ctx)
	if err != nil {
		h.metrics.Error(errors.New("catalog_failed"))
		failure(w, http.StatusInternalServerError, "internal_error")
		return
	}
	if route == "admin" {
		ok = respond(w, http.StatusOK, h.admin.report(h.revision, catalog))
		return
	}
	ok = respond(w, http.StatusOK, catalog)
}

func (h *handler) check(w http.ResponseWriter, r *http.Request) bool {
	id, answer, valid := readAnswer(w, r)
	if !valid {
		return failure(w, http.StatusBadRequest, "invalid_input")
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	solution, err := h.repo.Solution(ctx, id)
	cancel()
	if errors.Is(err, sql.ErrNoRows) {
		return failure(w, http.StatusNotFound, "not_found")
	}
	if err != nil {
		h.metrics.Error(errors.New("lookup_failed"))
		return failure(w, http.StatusInternalServerError, "internal_error")
	}

	start := time.Now()
	gradeCtx, stop := context.WithTimeout(r.Context(), 15*time.Second)
	defer stop()
	correct, method, err := h.grader.Check(gradeCtx, solution.Prompt, solution.Model, solution.Alternatives, answer)
	if errors.Is(err, grading.ErrRateLimited) {
		h.metrics.Record("grading.rate_limited", time.Since(start))
		return rateLimited(w)
	}
	if err != nil || (method != "exact" && method != "alternative" && method != "reject" && method != "ai") {
		h.admin.count("pending")
		h.metrics.Record("grading.unavailable", time.Since(start))
		if r.Context().Err() == nil {
			h.metrics.Error(errors.New("grading_unavailable"))
		}
		return failure(w, http.StatusServiceUnavailable, "grading_unavailable")
	}
	h.admin.count(method)
	h.metrics.Record("grading."+method, time.Since(start))
	if solution.Alternatives == nil {
		solution.Alternatives = []string{}
	}
	return respond(w, http.StatusOK, result{
		Correct: correct, Method: method, Model: solution.Model, Alternatives: solution.Alternatives, Explanation: solution.Explanation,
	})
}

func rateLimited(w http.ResponseWriter) bool {
	w.Header().Set("Retry-After", "60")
	return failure(w, http.StatusTooManyRequests, "rate_limited")
}

func failure(w http.ResponseWriter, status int, code string) bool {
	respond(w, status, map[string]string{"error": code})
	return false
}

func respond(w http.ResponseWriter, status int, value any) bool {
	w.WriteHeader(status)
	return json.NewEncoder(w).Encode(value) == nil
}
