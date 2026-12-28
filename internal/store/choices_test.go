package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode"
	"unicode/utf8"
)

// Check the choices sent to the learner against the answers used for grading.
// Unlike the English curriculum checks, this must also cover newly added subjects.
func checkChoiceQuestions(ctx context.Context, s *Store) error {
	catalog, err := s.Catalog(ctx)
	if err != nil {
		return err
	}
	for _, subject := range catalog.Subjects {
		for _, unit := range subject.Units {
			for _, q := range unit.Questions {
				if q.Format != "grammar" && q.Format != "reading" && len(q.Options) == 0 {
					continue
				}
				solution, err := s.Solution(ctx, q.ID)
				if err != nil {
					return fmt.Errorf("solution for %s: %w", q.ID, err)
				}
				if !slices.Equal(q.Options, solution.Options) {
					return fmt.Errorf("catalog and grading choices differ for %s", q.ID)
				}
				if err := validateChoices(q.Options, solution); err != nil {
					return fmt.Errorf("subject %s, unit %s, question %s: %w", subject.ID, unit.ID, q.ID, err)
				}
			}
		}
	}
	return nil
}

func validateChoices(options []string, solution Solution) error {
	if len(options) < 2 || len(options) > 6 {
		return fmt.Errorf("got %d choices, want 2 to 6", len(options))
	}
	seen := make(map[string]bool, len(options))
	for i, option := range options {
		// JavaScript trim also treats U+FEFF as whitespace.
		if option == "" || strings.TrimSpace(option) != option || strings.Trim(option, "\uFEFF") != option ||
			utf8.RuneCountInString(option) > 500 {
			return fmt.Errorf("invalid choice %d", i+1)
		}
		for _, r := range option {
			if r == utf8.RuneError || (unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t') {
				return fmt.Errorf("choice %d cannot be submitted", i+1)
			}
		}
		if seen[option] {
			return fmt.Errorf("duplicate choice %d", i+1)
		}
		seen[option] = true
	}
	if !seen[solution.Model] {
		return errors.New("model answer is not a choice")
	}
	if len(solution.Alternatives) > 0 {
		return errors.New("choice questions cannot have alternative answers")
	}
	return nil
}

func TestIntegrationChoiceQuestions(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN not set")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("invalid TEST_DATABASE_DSN")
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	if err := checkChoiceQuestions(ctx, New(db)); err != nil {
		t.Fatal(err)
	}
}

func TestChoiceQuestionsIncludeOtherSubjects(t *testing.T) {
	s, mock := mockStore(t)
	const options = `["A","B"]`
	mock.ExpectQuery(catalogSQL).WillReturnRows(catalogRows().
		AddRow("science-english", "英語", "u1", "単元", "q1", "問題文", "", 1, "writing", "", "null", "null", "teal", "book", "", false, "", "").
		AddRow("physics", "物理", "u2", "単元", "q2", "問題文", "", 0, "reading", "Text", options, "null", "teal", "book", "", false, "", ""))
	mock.ExpectQuery(solutionSQL).WithArgs("q2").WillReturnRows(solutionRows().
		AddRow("問題文", "", 0, "C", "reading", "Text", options))
	err := checkChoiceQuestions(t.Context(), s)
	if err == nil || !strings.Contains(err.Error(), "subject physics, unit u2, question q2: model answer is not a choice") {
		t.Fatalf("expected an unselectable model answer in physics, got %v", err)
	}
}

func TestValidateChoices(t *testing.T) {
	limit := strings.Repeat("水", 500)
	for _, tc := range []struct {
		name    string
		options []string
		model   string
		valid   bool
	}{
		{"two", []string{"A", "B"}, "B", true},
		{"six", []string{"A", "B", "C", "D", "E", "F"}, "F", true},
		{"case sensitive", []string{"mW", "MW"}, "mW", true},
		{"500 characters", []string{"A", limit}, limit, true},
		{"one", []string{"A"}, "A", false},
		{"seven", []string{"A", "B", "C", "D", "E", "F", "G"}, "A", false},
		{"duplicate", []string{"A", "B", "B"}, "A", false},
		{"empty", []string{"A", ""}, "A", false},
		{"leading space", []string{"A", " B"}, "A", false},
		{"trailing space", []string{"A", "B　"}, "A", false},
		{"byte order mark", []string{"A", "\uFEFFB"}, "A", false},
		{"control character", []string{"A", "B\x00C"}, "A", false},
		{"501 characters", []string{"A", limit + "水"}, "A", false},
		{"model differs in case", []string{"A", "B"}, "a", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateChoices(tc.options, Solution{Model: tc.model}); (err == nil) != tc.valid {
				t.Fatalf("valid = %t, want %t (error: %v)", err == nil, tc.valid, err)
			}
		})
	}
	if err := validateChoices([]string{"A", "B"}, Solution{Model: "A", Alternatives: []string{"B"}}); err == nil {
		t.Fatal("choice grading ignores alternative answers")
	}
}
