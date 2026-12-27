package api

import (
	"crypto/subtle"
	"maps"
	"net/http"
	"os"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/asari194617/taskly-learn/internal/store"
)

// Keep only aggregate counts, scoped to the lifetime of this service instance.
type adminState struct {
	token     string
	providers map[string]bool
	mu        sync.Mutex
	counts    map[string]uint64
}

func newAdminState(originToken string) *adminState {
	token := os.Getenv("LEARN_ADMIN_TOKEN")
	if utf8.RuneCountInString(token) < 32 || token == originToken || strings.IndexFunc(token, unicode.IsSpace) >= 0 {
		return nil
	}
	return &adminState{
		token: token,
		providers: map[string]bool{
			"cohere":    strings.TrimSpace(os.Getenv("COHERE_API_KEY")) != "",
			"deepinfra": strings.TrimSpace(os.Getenv("DEEPINFRA_API_KEY")) != "",
			"openai":    strings.TrimSpace(os.Getenv("OPENAI_API_KEY")) != "",
		},
		counts: map[string]uint64{"exact": 0, "alternative": 0, "reject": 0, "ai": 0, "pending": 0},
	}
}

func (a *adminState) authorized(r *http.Request) bool {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	return ok && len(r.Header.Values("Authorization")) == 1 && strings.EqualFold(scheme, "Bearer") &&
		subtle.ConstantTimeCompare([]byte(token), []byte(a.token)) == 1
}

// Only known methods are counted. Never store an answer, user ID or IP here.
func (a *adminState) count(method string) {
	if a == nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ok := a.counts[method]; ok {
		a.counts[method]++
	}
}

type adminReport struct {
	Revision  string            `json:"revision"`
	Providers map[string]bool   `json:"providers"`
	Grading   map[string]uint64 `json:"grading"`
	Subjects  []subjectReport   `json:"subjects"`
}

type subjectReport struct {
	ID    string       `json:"id"`
	Title string       `json:"title"`
	Units []unitReport `json:"units"`
}

type unitReport struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Total    int    `json:"total"`
	Required int    `json:"required"`
}

func (a *adminState) report(revision string, catalog store.Catalog) adminReport {
	a.mu.Lock()
	counts := maps.Clone(a.counts)
	a.mu.Unlock()
	report := adminReport{Revision: revision, Providers: a.providers, Grading: counts, Subjects: make([]subjectReport, 0, len(catalog.Subjects))}
	for _, subject := range catalog.Subjects {
		summary := subjectReport{ID: subject.ID, Title: subject.Title, Units: make([]unitReport, 0, len(subject.Units))}
		for _, unit := range subject.Units {
			u := unitReport{ID: unit.ID, Title: unit.Title, Total: len(unit.Questions)}
			for _, question := range unit.Questions {
				if question.Required {
					u.Required++
				}
			}
			summary.Units = append(summary.Units, u)
		}
		report.Subjects = append(report.Subjects, summary)
	}
	return report
}
