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
	"github.com/go-sql-driver/mysql"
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
		if _, err := s.Record(t.Context(), sub, "q", Attempt{Correct: true}, 0); err == nil {
			t.Errorf("write accepted %q", sub)
		}
	}
	for _, id := range []string{"", "q ", "q\n", "q?", strings.Repeat("a", 65)} {
		if _, err := s.Record(t.Context(), "1", id, Attempt{Correct: true}, 0); err == nil {
			t.Errorf("accepted question %q", id)
		}
	}
	for _, day := range []int{-1, 100000000} {
		if _, err := s.Record(t.Context(), "1", "q", Attempt{Correct: true}, day); err == nil {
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
		got, err := s.Record(t.Context(), "1", id, Attempt{Correct: false}, day)
		if err != nil || !reflect.DeepEqual(got.History, History{Daily: map[int]int{day: 1}}) {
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
			if got, err := s.Record(t.Context(), "1", "q", Attempt{Correct: true}, 1); !errors.Is(err, wantErr) || !reflect.DeepEqual(got, Receipt{}) {
				t.Fatalf("expected no history and %v, got %+v, %v", wantErr, got, err)
			}
		})
	}
}

func TestAttemptReceipt(t *testing.T) {
	s, m := mockStore(t)
	a := Attempt{ID: "99fa97c0-526a-492c-ab9f-beed7e377620", Correct: true, Method: "exact"}
	if _, err := s.Replay(t.Context(), "1", "q", "invalid"); err == nil {
		t.Fatal("invalid attempt id")
	}
	if _, err := s.Record(t.Context(), "1", "q", Attempt{ID: "not-a-uuid"}, 0); err == nil {
		t.Fatal("invalid attempt id")
	}
	get := func() *sqlmock.ExpectedQuery {
		return m.ExpectQuery(attemptSQL).WithArgs("1", "q", a.ID)
	}
	get().WillReturnError(sql.ErrNoRows)
	if _, err := s.Replay(t.Context(), "1", "q", a.ID); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	insert := func() *sqlmock.ExpectedExec {
		m.ExpectBegin()
		m.ExpectExec(recordSQL).WithArgs("1", "q", true, true).WillReturnResult(sqlmock.NewResult(0, 1))
		return m.ExpectExec(insertAttemptSQL).WithArgs("1", "q", a.ID, true, "exact")
	}
	insert().WillReturnError(io.ErrUnexpectedEOF)
	m.ExpectRollback()
	if _, err := s.Record(t.Context(), "1", "q", a, 1); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatal(err)
	}
	insert().WillReturnResult(sqlmock.NewResult(0, 1))
	m.ExpectExec(dailySQL).WithArgs("1", "q", 1).WillReturnResult(sqlmock.NewResult(0, 1))
	m.ExpectQuery(progressSQL+" AND p.question_id = ?").WithArgs("1", "q").WillReturnRows(progressRows().AddRow("q", true, 1, 1, 1))
	m.ExpectCommit()
	m.ExpectExec(pruneAttemptsSQL).WillReturnError(io.ErrUnexpectedEOF)
	receipt, err := s.Record(t.Context(), "1", "q", a, 1)
	if err != nil || receipt.Replayed || receipt.History.Correct != 1 {
		t.Fatal(receipt, err)
	}
	insert().WillReturnError(&mysql.MySQLError{Number: 1062})
	m.ExpectRollback()
	get().WillReturnRows(sqlmock.NewRows([]string{"correct", "method"}).AddRow(true, "exact"))
	m.ExpectQuery(progressSQL+" AND p.question_id = ?").WithArgs("1", "q").WillReturnRows(progressRows().AddRow("q", false, 1, 1, 2))
	receipt, err = s.Record(t.Context(), "1", "q", a, 1)
	if err != nil || !receipt.Replayed || receipt.Attempt != a || receipt.History.Last || receipt.History.Daily[1] != 2 {
		t.Fatal(receipt, err)
	}
}
