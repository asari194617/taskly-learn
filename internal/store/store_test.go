package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func mockStore(t *testing.T) (*Store, sqlmock.Sqlmock) {
	t.Helper()
	db, mock, err := sqlmock.New(sqlmock.QueryMatcherOption(sqlmock.QueryMatcherEqual), sqlmock.MonitorPingsOption(true))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		db.Close()
	})
	return New(db), mock
}

func TestPing(t *testing.T) {
	s, mock := mockStore(t)
	mock.ExpectPing()
	mock.ExpectPing().WillReturnError(io.ErrUnexpectedEOF)
	if err := s.Ping(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := s.Ping(t.Context()); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("ping error = %v", err)
	}
}

func catalogRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"id", "title", "id", "title", "id", "prompt", "hint", "required", "format", "passage", "options", "vocabulary", "theme", "icon", "artwork", "general_choice", "figure_src", "figure_alt"})
}

func TestCatalog(t *testing.T) {
	s, mock := mockStore(t)
	const vocabulary = `[{"term":"read","meaning":"読む","forms":["reading"]}]`
	rows := catalogRows().
		AddRow("b", "英語", "u1", "動詞", "q2", "書く", "w", 1, "writing", "", "null", vocabulary, "teal", "book", "", false, "", "").
		AddRow("b", "英語", "u1", "動詞", "q1", "読む", "", 0, "reading", "Read this.", `["読む","書く"]`, nil, "teal", "book", "", false, "", "").
		AddRow("b", "英語", "u2", "名詞", "q3", "水", "", 1, "writing", "", "null", "null", "teal", "book", "", false, "", "").
		AddRow("a", "数学", "u3", "加算", "q4", "1+1", "", 0, "reading", "数式", `["2","3"]`, "null", "blue", "activity", "/lesson-media/math.webp", true, "/lesson-media/addition.webp", "数直線")
	mock.ExpectQuery(catalogSQL).WillReturnRows(rows).RowsWillBeClosed()
	got, err := s.Catalog(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	want := Catalog{Subjects: []Subject{
		{ID: "b", Title: "英語", Theme: "teal", Icon: "book", Units: []Unit{
			{ID: "u1", Title: "動詞", Vocabulary: []VocabularyTerm{{Term: "read", Meaning: "読む", Forms: []string{"reading"}}}, Questions: []Question{
				{Exercise: Exercise{Format: "writing"}, ID: "q2", Prompt: "書く", Hint: "w", Required: true},
				{Exercise: Exercise{Format: "reading", Passage: "Read this.", Options: []string{"読む", "書く"}}, ID: "q1", Prompt: "読む"},
			}},
			{ID: "u2", Title: "名詞", Questions: []Question{{Exercise: Exercise{Format: "writing"}, ID: "q3", Prompt: "水", Required: true}}},
		}},
		{ID: "a", Title: "数学", Theme: "blue", Icon: "activity", Artwork: "/lesson-media/math.webp", Units: []Unit{
			{ID: "u3", Title: "加算", Questions: []Question{{
				Exercise: Exercise{Format: "reading", Passage: "数式", Options: []string{"2", "3"}},
				ID:       "q4", Prompt: "1+1", GeneralChoice: true,
				Figure: &Figure{Src: "/lesson-media/addition.webp", Alt: "数直線"},
			}}},
		}},
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ordered catalog = %+v, want %+v", got, want)
	}
}

func TestEmptyCatalog(t *testing.T) {
	s, mock := mockStore(t)
	mock.ExpectQuery(catalogSQL).WillReturnRows(catalogRows()).RowsWillBeClosed()
	got, err := s.Catalog(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(got)
	if err != nil || string(encoded) != `{"subjects":[]}` {
		t.Fatalf("empty catalog = %s, %v", encoded, err)
	}
}

func solutionRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"prompt", "explanation", "position", "answer_text", "format", "passage", "options"})
}

func TestSolution(t *testing.T) {
	for _, tc := range []struct {
		name         string
		alternatives []string
	}{
		{"model only", []string{}},
		{"multiple alternatives", []string{"Water froze.", "The water turned to ice."}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, mock := mockStore(t)
			rows := solutionRows().AddRow("水が凍った。", "過去形", 0, "The water froze.", "writing", "", "null")
			for i, alternative := range tc.alternatives {
				rows.AddRow("水が凍った。", "過去形", i+1, alternative, "writing", "", "null")
			}
			mock.ExpectQuery(solutionSQL).WithArgs("q1").WillReturnRows(rows).RowsWillBeClosed()
			got, err := s.Solution(t.Context(), "q1")
			want := Solution{
				Exercise: Exercise{Format: "writing"}, Prompt: "水が凍った。", Explanation: "過去形", Model: "The water froze.",
				Alternatives: tc.alternatives,
			}
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("solution = %+v, %v, want %+v", got, err, want)
			}
		})
	}
}

func TestMissingSolution(t *testing.T) {
	s, mock := mockStore(t)
	mock.ExpectQuery(solutionSQL).WithArgs("unknown").WillReturnRows(solutionRows()).RowsWillBeClosed()
	if _, err := s.Solution(t.Context(), "unknown"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("unknown question error = %v", err)
	}
	mock.ExpectQuery(solutionSQL).WithArgs("broken").WillReturnRows(solutionRows().AddRow("p", "e", 1, "alt", "writing", "", "null")).RowsWillBeClosed()
	if _, err := s.Solution(t.Context(), "broken"); err == nil || errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("missing model error = %v", err)
	}
}

func TestNoPartialResults(t *testing.T) {
	s, mock := mockStore(t)
	for _, streamFailed := range []bool{false, true} {
		questions := catalogRows().AddRow("s", "S", "u", "U", "q", "p", "h", 1, "writing", "", "null", "null", "teal", "book", "", false, "", "").AddRow("s", "S", "u", "U", "q2", "p", "h", nil, "writing", "", "null", "null", "teal", "book", "", false, "", "")
		answers := solutionRows().AddRow("p", "e", 0, "model", "writing", "", "null").AddRow("p", "e", 1, nil, "writing", "", "null")
		if streamFailed {
			questions.RowError(1, io.ErrUnexpectedEOF)
			answers.RowError(1, io.ErrUnexpectedEOF)
		}
		mock.ExpectQuery(catalogSQL).WillReturnRows(questions).RowsWillBeClosed()
		mock.ExpectQuery(solutionSQL).WithArgs("q").WillReturnRows(answers).RowsWillBeClosed()
		if got, err := s.Catalog(t.Context()); err == nil || got.Subjects != nil {
			t.Fatalf("invalid catalog rows returned %+v, %v", got, err)
		}
		if got, err := s.Solution(t.Context(), "q"); err == nil || !reflect.DeepEqual(got, Solution{}) {
			t.Fatalf("invalid solution rows returned %+v, %v", got, err)
		}
	}
}

func TestCanceledQueries(t *testing.T) {
	s, _ := mockStore(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := s.Catalog(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("catalog error = %v", err)
	}
	if _, err := s.Solution(ctx, "q"); !errors.Is(err, context.Canceled) {
		t.Fatalf("solution error = %v", err)
	}
}
