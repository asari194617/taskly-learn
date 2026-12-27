package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func progressRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"question_id", "last_correct", "correct_count", "epoch_day", "attempt_count"})
}

func TestProgress(t *testing.T) {
	s, mock := mockStore(t)
	mock.ExpectQuery(progressSQL).WithArgs("1").WillReturnRows(progressRows()).RowsWillBeClosed()
	empty, err := s.Progress(t.Context(), "1")
	if err != nil || empty == nil || len(empty) != 0 {
		t.Fatalf("new account: %v, %v", empty, err)
	}

	const sub = "18446744073709551615"
	mock.ExpectQuery(progressSQL).WithArgs(sub).WillReturnRows(progressRows().
		AddRow("a", false, 2, 0, 3).
		AddRow("b", true, 1, 1, 1).
		AddRow("a", false, 2, 1, 2)).RowsWillBeClosed()
	got, err := s.Progress(t.Context(), sub)
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(got)
	if err != nil || string(body) != `{"a":{"last":false,"correct":2,"daily":{"0":3,"1":2}},"b":{"last":true,"correct":1,"daily":{"1":1}}}` {
		t.Fatalf("unexpected progress JSON: %s, %v", body, err)
	}
}

func TestProgressRejectsInvalidKeys(t *testing.T) {
	s, _ := mockStore(t)
	for _, sub := range []string{"", "0", "+1", "-1", "01", "1 ", "1e8", "18446744073709551616"} {
		if _, err := s.Progress(t.Context(), sub); err == nil {
			t.Errorf("read accepted %q", sub)
		}
		if _, err := s.Record(t.Context(), sub, "q", true, 0); err == nil {
			t.Errorf("write accepted %q", sub)
		}
	}
	for _, id := range []string{"", "q ", "q\n", "q?", strings.Repeat("a", 65)} {
		if _, err := s.Record(t.Context(), "1", id, true, 0); err == nil {
			t.Errorf("accepted question %q", id)
		}
	}
	for _, day := range []int{-1, 100000000} {
		if _, err := s.Record(t.Context(), "1", "q", true, day); err == nil {
			t.Errorf("accepted day %d", day)
		}
	}
}

func TestProgressNeverReturnsPartialHistory(t *testing.T) {
	s, mock := mockStore(t)
	for _, invalid := range []*sqlmock.Rows{
		progressRows().AddRow("q", 1, 1, 0, 1).AddRow("q", 1, 1, 1, nil),
		progressRows().AddRow("q", 1, 1, 0, 1).AddRow("q", 1, 1, 1, 1).RowError(1, io.ErrUnexpectedEOF),
	} {
		mock.ExpectQuery(progressSQL).WithArgs("1").WillReturnRows(invalid).RowsWillBeClosed()
		if got, err := s.Progress(t.Context(), "1"); err == nil || got != nil {
			t.Fatalf("expected no partial history, got %v, %v", got, err)
		}
	}
}

func TestRecord(t *testing.T) {
	s, mock := mockStore(t)
	id := strings.Repeat("Qa_-", 16)
	for _, day := range []int{0, 99999999} {
		mock.ExpectBegin()
		mock.ExpectExec(recordSQL).WithArgs("1", id, false, false).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectExec(dailySQL).WithArgs("1", id, day).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectQuery(progressSQL+" AND p.question_id = ?").WithArgs("1", id).
			WillReturnRows(progressRows().AddRow(id, false, 0, day, 1)).RowsWillBeClosed()
		mock.ExpectCommit()
		got, err := s.Record(t.Context(), "1", id, false, day)
		if err != nil || !reflect.DeepEqual(got, History{Daily: map[int]int{day: 1}}) {
			t.Fatalf("wrong history returned: %+v, %v", got, err)
		}
	}
}

func TestRecordFailure(t *testing.T) {
	for _, stage := range []string{"begin", "summary", "day", "query", "missing", "commit"} {
		t.Run(stage, func(t *testing.T) {
			s, mock := mockStore(t)
			wantErr := io.ErrUnexpectedEOF
			begin := mock.ExpectBegin()
			switch stage {
			case "begin":
				begin.WillReturnError(wantErr)
			default:
				summary := mock.ExpectExec(recordSQL).WithArgs("1", "q", true, true)
				if stage == "summary" {
					summary.WillReturnError(wantErr)
					break
				}
				summary.WillReturnResult(sqlmock.NewResult(0, 1))
				daily := mock.ExpectExec(dailySQL).WithArgs("1", "q", 1)
				if stage == "day" {
					daily.WillReturnError(wantErr)
					break
				}
				daily.WillReturnResult(sqlmock.NewResult(0, 1))
				query := mock.ExpectQuery(progressSQL+" AND p.question_id = ?").WithArgs("1", "q")
				switch stage {
				case "query":
					query.WillReturnError(wantErr)
				case "missing":
					query.WillReturnRows(progressRows())
					wantErr = sql.ErrNoRows
				case "commit":
					query.WillReturnRows(progressRows().AddRow("q", true, 1, 1, 1))
					mock.ExpectCommit().WillReturnError(wantErr)
				}
			}
			if stage != "begin" && stage != "commit" {
				mock.ExpectRollback()
			}
			if got, err := s.Record(t.Context(), "1", "q", true, 1); !errors.Is(err, wantErr) || !reflect.DeepEqual(got, History{}) {
				t.Fatalf("expected no history and %v, got %+v, %v", wantErr, got, err)
			}
		})
	}
}
