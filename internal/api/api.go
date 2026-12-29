// Package api exposes exercises without sending solutions until grading.
package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/asari194617/taskly-learn/internal/grading"
	"github.com/asari194617/taskly-learn/internal/identity"
	"github.com/asari194617/taskly-learn/internal/store"
)

type Repository interface {
	Catalog(context.Context) (store.Catalog, error)
	Overview(context.Context) (store.Overview, error)
	Solution(context.Context, string) (store.Solution, error)
	Ping(context.Context) error
	Progress(ctx context.Context, sub string) (store.Progress, error)
	Replay(ctx context.Context, sub, questionID, id string) (store.Receipt, error)
	Record(ctx context.Context, sub, questionID string, attempt store.Attempt, day int) (store.Receipt, error)
}

type Authenticator interface {
	http.Handler
	Identity(ctx context.Context, r *http.Request) (identity.User, error)
}

type Grader interface {
	Check(ctx context.Context, prompt, model string, alternatives []string, answer string) (correct bool, method string, err error)
	CheckTranslation(ctx context.Context, prompt, model string, alternatives []string, answer string) (correct bool, method string, err error)
}

type Metrics interface {
	Record(event string, duration time.Duration)
	Error(error)
}

type handler struct {
	repo         Repository
	grader       Grader
	metrics      Metrics
	token        string
	revision     string
	deployedFile string
	requests     limiter
	admin        *adminState
	auth         Authenticator
}

type result struct {
	Correct      bool          `json:"correct"`
	Method       string        `json:"method"`
	Model        string        `json:"model"`
	Alternatives []string      `json:"alternatives"`
	Explanation  string        `json:"explanation"`
	History      store.History `json:"history"`
	Replayed     bool          `json:"replayed,omitempty"`
}

type account struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Admin bool   `json:"admin"`
}

type catalogResponse struct {
	store.Catalog
	learnerProgress
}

type overviewResponse struct {
	store.Overview
	learnerProgress
}

type learnerProgress struct {
	Account  account        `json:"account"`
	Progress store.Progress `json:"progress"`
}

const appOrigin = "https://learn.taskly.iy0306.com"

func New(repo Repository, grader Grader, metrics Metrics, token string, auth Authenticator) http.Handler {
	return &handler{
		repo: repo, grader: grader, metrics: metrics, token: token, auth: auth,
		revision: os.Getenv("LEARN_REVISION"), deployedFile: os.Getenv("LEARN_DEPLOYED_FILE"),
		admin: newAdminState(),
	}
}

// JST has a fixed UTC offset. Offset the timestamp before computing the epoch day.
func jstDay(t time.Time) int { return int(t.Add(9*time.Hour).Unix() / 86400) }

func (h *handler) reportFailure(r *http.Request, code string) {
	// A disconnected client can surface as a generic dependency error.
	// Check the original request so internal deadlines still trigger alerts.
	if r.Context().Err() != context.Canceled {
		h.metrics.Error(errors.New(code))
	}
}

func (h *handler) check(w http.ResponseWriter, r *http.Request, sub string) bool {
	input, valid := readAnswer(w, r)
	if !valid {
		return failure(w, http.StatusBadRequest, "invalid_input")
	}
	id, answer := input.questionID, input.answer
	now := time.Now()
	day := jstDay(now)
	if !input.answeredAt.IsZero() {
		// Keep the study date through a brief outage, with bounded clock skew and replay age.
		if input.answeredAt.After(now.Add(5 * time.Minute)) {
			return failure(w, http.StatusBadRequest, "invalid_answer_time")
		}
		if input.answeredAt.Before(now) {
			day = jstDay(input.answeredAt)
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	solution, err := h.repo.Solution(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return failure(w, http.StatusNotFound, "not_found")
	}
	if err != nil {
		h.reportFailure(r, "lookup_failed")
		return failure(w, http.StatusInternalServerError, "internal_error")
	}
	if len(solution.Options) > 0 && !slices.Contains(solution.Options, answer) {
		return failure(w, http.StatusBadRequest, "invalid_option")
	}

	if input.attemptID != "" {
		receipt, err := h.repo.Replay(ctx, sub, id, input.attemptID)
		if err == nil {
			return respondGrade(w, solution, receipt)
		}
		if !errors.Is(err, sql.ErrNoRows) {
			h.reportFailure(r, "progress_failed")
			return failure(w, http.StatusServiceUnavailable, "progress_unavailable")
		}
	}

	// Even a delayed retry can recover a grade that already committed. Only new
	// evaluations are limited to the offline submission window.
	if !input.answeredAt.IsZero() && input.answeredAt.Before(now.Add(-7*24*time.Hour)) {
		return failure(w, http.StatusGone, "answer_expired")
	}

	start := time.Now()
	gradeCtx, stop := context.WithTimeout(r.Context(), 15*time.Second)
	defer stop()
	var correct bool
	var method string
	if len(solution.Options) > 0 {
		correct, method = answer == solution.Model, "reject"
		if correct {
			method = "exact"
		}
	} else {
		prompt := solution.Prompt
		if solution.Passage != "" {
			prompt += "\n" + solution.Passage
		}
		check := h.grader.Check
		if solution.Format == "translation" {
			check = h.grader.CheckTranslation
		}
		correct, method, err = check(gradeCtx, prompt, solution.Model, solution.Alternatives, answer)
	}
	if errors.Is(err, grading.ErrRateLimited) {
		h.metrics.Record("grading.rate_limited", time.Since(start))
		return rateLimited(w)
	}
	if err != nil || (method != "exact" && method != "alternative" && method != "reject" && method != "ai") {
		h.admin.count("pending")
		h.metrics.Record("grading.unavailable", time.Since(start))
		h.reportFailure(r, "grading_unavailable")
		return failure(w, http.StatusServiceUnavailable, "grading_unavailable")
	}
	duration := time.Since(start)
	saveCtx, done := context.WithTimeout(r.Context(), 3*time.Second)
	attempt := store.Attempt{ID: input.attemptID, Correct: correct, Method: method}
	receipt, err := h.repo.Record(saveCtx, sub, id, attempt, day)
	done()
	if err != nil {
		h.reportFailure(r, "record_failed")
		return failure(w, http.StatusServiceUnavailable, "progress_unavailable")
	}
	if !receipt.Replayed {
		h.admin.count(method)
		h.metrics.Record("grading."+method, duration)
	}
	return respondGrade(w, solution, receipt)
}

func respondGrade(w http.ResponseWriter, solution store.Solution, receipt store.Receipt) bool {
	if solution.Alternatives == nil {
		solution.Alternatives = []string{}
	}
	return respond(w, http.StatusOK, result{
		Correct: receipt.Correct, Method: receipt.Method, Model: solution.Model, Alternatives: solution.Alternatives,
		Explanation: solution.Explanation, History: receipt.History, Replayed: receipt.Replayed,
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
