package store

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func overviewRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"id", "title", "theme", "icon", "artwork", "id", "title", "id", "required"})
}

func TestOverview(t *testing.T) {
	s, mock := mockStore(t)
	rows := overviewRows().
		AddRow("b", "英語", "teal", "book", "", "u1", "動詞", "q2", 1).
		AddRow("b", "英語", "teal", "book", "", "u1", "動詞", "q1", 0).
		AddRow("b", "英語", "teal", "book", "", "u2", "名詞", "q3", 1).
		AddRow("a", "数学", "blue", "activity", "/lesson-media/math.webp", "u3", "加算", "q4", 0)
	mock.ExpectQuery(overviewSQL).WillReturnRows(rows).RowsWillBeClosed()
	got, err := s.Overview(t.Context())
	want := Overview{Subjects: []OverviewSubject{
		{ID: "b", Title: "英語", Theme: "teal", Icon: "book", Units: []OverviewUnit{
			{ID: "u1", Title: "動詞", Questions: []OverviewQuestion{{ID: "q2", Required: true}, {ID: "q1"}}},
			{ID: "u2", Title: "名詞", Questions: []OverviewQuestion{{ID: "q3", Required: true}}},
		}},
		{ID: "a", Title: "数学", Theme: "blue", Icon: "activity", Artwork: "/lesson-media/math.webp", Units: []OverviewUnit{
			{ID: "u3", Title: "加算", Questions: []OverviewQuestion{{ID: "q4"}}},
		}},
	}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("ordered overview = %+v, %v, want %+v", got, err, want)
	}
}

func TestEmptyOverview(t *testing.T) {
	s, mock := mockStore(t)
	mock.ExpectQuery(overviewSQL).WillReturnRows(overviewRows()).RowsWillBeClosed()
	got, err := s.Overview(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(got)
	if err != nil || string(encoded) != `{"subjects":[]}` {
		t.Fatalf("empty overview = %s, %v", encoded, err)
	}
}

func TestOverviewNeverReturnsPartialResults(t *testing.T) {
	for _, streamFailed := range []bool{false, true} {
		s, mock := mockStore(t)
		rows := overviewRows().
			AddRow("s", "S", "teal", "book", "", "u", "U", "q1", 1).
			AddRow("s", "S", "teal", "book", "", "u", "U", "q2", nil)
		if streamFailed {
			rows.RowError(1, io.ErrUnexpectedEOF)
		}
		mock.ExpectQuery(overviewSQL).WillReturnRows(rows).RowsWillBeClosed()
		if got, err := s.Overview(t.Context()); err == nil || got.Subjects != nil {
			t.Fatalf("invalid overview rows returned %+v, %v", got, err)
		}
	}
}

func TestCanceledOverviewQuery(t *testing.T) {
	s, _ := mockStore(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := s.Overview(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("overview error = %v", err)
	}
}
