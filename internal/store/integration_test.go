package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	_ "github.com/go-sql-driver/mysql"
)

// TestIntegrationStore reads the Atlas-migrated database without altering fixtures.
func TestIntegrationStore(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN not set")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("invalid TEST_DATABASE_DSN")
	}
	defer db.Close()
	// This also verifies that every query releases its connection.
	db.SetMaxOpenConns(1)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	s := New(db)
	if err := s.Ping(ctx); err != nil {
		t.Fatal(err)
	}

	catalog, err := s.Catalog(ctx)
	if err != nil {
		t.Fatal(err)
	}
	overview, err := s.Overview(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var expected []OverviewSubject
	for _, subject := range catalog.Subjects {
		outline := OverviewSubject{ID: subject.ID, Title: subject.Title, Theme: subject.Theme, Icon: subject.Icon, Artwork: subject.Artwork}
		for _, unit := range subject.Units {
			block := OverviewUnit{ID: unit.ID, Title: unit.Title}
			for _, question := range unit.Questions {
				block.Questions = append(block.Questions, OverviewQuestion{ID: question.ID, Required: question.Required})
			}
			outline.Units = append(outline.Units, block)
		}
		expected = append(expected, outline)
	}
	if !reflect.DeepEqual(overview.Subjects, expected) {
		t.Fatal("overview changed the order, visibility, or metadata of published material")
	}
	idx := slices.IndexFunc(catalog.Subjects, func(subject Subject) bool {
		return subject.ID == "science-english"
	})
	if idx < 0 {
		t.Fatal("science-english is missing")
	}
	english := catalog.Subjects[idx]
	sizes := []int{10, 9, 10, 10, 10, 10, 10, 6, 6, 6, 6}
	if english.Title != "科学技術英語" || len(english.Units) != len(sizes) {
		t.Fatalf("subject %q, units = %d", english.Title, len(english.Units))
	}
	terms := 0
	for i, unit := range english.Units {
		if len(unit.Vocabulary) == 0 {
			t.Errorf("%s is missing a vocabulary preview", unit.ID)
		}
		for _, item := range unit.Vocabulary {
			if item.Term == "" || item.Meaning == "" {
				t.Errorf("%s has an incomplete vocabulary entry", unit.ID)
			}
		}
		terms += len(unit.Vocabulary)
		if unit.ID != fmt.Sprintf("se-%d", i+1) || len(unit.Questions) != sizes[i]+2 {
			t.Fatalf("unit %d = %q, questions = %d", i+1, unit.ID, len(unit.Questions))
		}
		exerciseNumber := 0
		for j, question := range unit.Questions {
			var expectedID string
			switch j {
			case 2:
				expectedID = unit.ID + "-vocab-1"
			case 6:
				expectedID = unit.ID + "-vocab-2"
			default:
				exerciseNumber++
				expectedID = fmt.Sprintf("%s-%d", unit.ID, exerciseNumber)
			}
			vocabulary := j == 2 || j == 6
			if question.ID != expectedID || question.Required != (j < 5) || question.GeneralChoice != vocabulary {
				t.Errorf("%s question %d = %q, required = %t, generalChoice = %t", unit.ID, j+1, question.ID, question.Required, question.GeneralChoice)
			}
			solution, err := s.Solution(ctx, question.ID)
			if err != nil {
				t.Fatalf("solution %s: %v", question.ID, err)
			}
			if question.Prompt == "" || question.Hint == "" || question.Prompt != solution.Prompt ||
				solution.Explanation == "" || question.Format != solution.Format ||
				question.Passage != solution.Passage || !slices.Equal(question.Options, solution.Options) {
				t.Errorf("incomplete exercise %s", question.ID)
			}
			format := "writing"
			switch i {
			case 7:
				format = "grammar"
			case 8:
				format = "rewrite"
			case 9:
				format = "composition"
			case 10:
				format = "reading"
				if exerciseNumber%2 == 0 {
					format = "translation"
				}
			}
			if vocabulary {
				format = "reading"
			}
			if question.Format != format || ((format == "grammar" || format == "reading" || format == "translation") && question.Passage == "") {
				t.Errorf("exercise %s has wrong format or missing passage: %+v", question.ID, question.Exercise)
			}
			if format == "grammar" || format == "reading" {
				if len(question.Options) != 4 || len(solution.Alternatives) != 0 || !slices.Contains(question.Options, solution.Model) {
					t.Errorf("invalid choice set for %s", question.ID)
				}
				options := map[string]bool{}
				for _, option := range question.Options {
					if option == "" || option != strings.TrimSpace(option) || options[option] || utf8.RuneCountInString(option) > 500 {
						t.Errorf("invalid option for %s", question.ID)
					}
					options[option] = true
				}
			} else if len(question.Options) != 0 || len(solution.Alternatives) == 0 {
				t.Errorf("invalid written exercise %s", question.ID)
			}
			seen := map[string]bool{}
			for _, answer := range append([]string{solution.Model}, solution.Alternatives...) {
				normalized := strings.TrimSuffix(strings.Join(strings.Fields(answer), " "), ".")
				if normalized == "" || utf8.RuneCountInString(answer) > 500 || seen[normalized] {
					t.Errorf("empty, overlong or duplicate answer for %s", question.ID)
				}
				seen[normalized] = true
			}
		}
	}
	if terms != 100 {
		t.Errorf("vocabulary total = %d, want 100", terms)
	}
	t.Run("vocabulary transfer", func(t *testing.T) {
		testCatalogVocabulary(t, ctx, db, english)
	})
	for _, id := range []string{"", "missing", "' OR 1=1 -- "} {
		if _, err := s.Solution(ctx, id); !errors.Is(err, sql.ErrNoRows) {
			t.Errorf("solution %q error = %v, want sql.ErrNoRows", id, err)
		}
	}
	cancel()
	if _, err := s.Catalog(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("catalog after cancellation: %v", err)
	}
	if _, err := s.Solution(ctx, "se-1-1"); !errors.Is(err, context.Canceled) {
		t.Errorf("solution after cancellation: %v", err)
	}
}

func testCatalogVocabulary(t *testing.T, ctx context.Context, db *sql.DB, subject Subject) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	// An earlier draft without a model answer must not take the vocabulary
	// away from the first published question.
	if _, err := tx.ExecContext(ctx, `INSERT INTO questions
		(id, unit_id, prompt, hint, explanation, required, position)
		VALUES ('draft', ?, 'Draft', '', '', 0, 0)`, subject.Units[0].ID); err != nil {
		t.Fatal(err)
	}
	var wantBytes int
	if err := tx.QueryRowContext(ctx, `SELECT SUM(OCTET_LENGTH(vocabulary))
		FROM units WHERE subject_id = ?`, subject.ID).Scan(&wantBytes); err != nil {
		t.Fatal(err)
	}
	rows, err := tx.QueryContext(ctx, catalogSQL)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var gotBytes int
	var ids, wantIDs []string
	firstQuestion := make(map[string]bool)
	for _, unit := range subject.Units {
		firstQuestion[unit.Questions[0].ID] = true
		for _, question := range unit.Questions {
			wantIDs = append(wantIDs, question.ID)
		}
	}
	for rows.Next() {
		var subjectID, questionID string
		var skip, vocabulary sql.RawBytes
		if err := rows.Scan(&subjectID, &skip, &skip, &skip, &questionID, &skip, &skip, &skip,
			&skip, &skip, &skip, &vocabulary, &skip, &skip, &skip, &skip, &skip, &skip); err != nil {
			t.Fatal(err)
		}
		if subjectID != subject.ID {
			continue
		}
		ids = append(ids, questionID)
		if firstQuestion[questionID] != (vocabulary != nil) {
			t.Errorf("unexpected vocabulary on %s (%d bytes)", questionID, len(vocabulary))
		}
		gotBytes += len(vocabulary)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if gotBytes != wantBytes || !slices.Equal(ids, wantIDs) {
		t.Errorf("got %d vocabulary bytes and questions %v, want %d bytes and %v", gotBytes, ids, wantBytes, wantIDs)
	}
}
