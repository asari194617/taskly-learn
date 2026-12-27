package integration

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/asari194617/taskly-learn/internal/store"
	_ "github.com/go-sql-driver/mysql"
)

func TestIntegrationProgress(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN not set")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	s := store.New(db)
	// Adjacent unsigned account IDs must remain distinct above both 2^53 and 2^63.
	const (
		first   = "18446744073709551615"
		second  = "18446744073709551614"
		q       = "se-1-1"
		day     = 20814
		devices = 12
	)
	for _, sub := range []string{first, second} {
		got, err := s.Progress(ctx, sub)
		if err != nil || got == nil || len(got) != 0 {
			t.Fatalf("expected an unused test account, got %v, %v", got, err)
		}
	}
	defer func() {
		for _, sub := range []string{first, second} {
			if _, err := db.Exec("DELETE FROM question_progress WHERE user_id = CAST(? AS UNSIGNED)", sub); err != nil {
				t.Error(err)
			}
		}
	}()

	t.Run("concurrent first attempts", func(t *testing.T) {
		type result struct {
			history store.History
			err     error
		}
		start := make(chan struct{})
		results := make(chan result, devices)
		for range devices {
			go func() {
				<-start
				h, err := s.Record(ctx, first, q, true, day)
				results <- result{h, err}
			}()
		}
		close(start)
		seen := make(map[int]bool)
		for range devices {
			r := <-results
			n := r.history.Daily[day]
			if r.err != nil || !r.history.Last || r.history.Correct != n ||
				n < 1 || n > devices || seen[n] {
				t.Errorf("inconsistent write result: %+v, %v", r.history, r.err)
			}
			seen[n] = true
		}
	})

	h, err := s.Record(ctx, first, q, false, day+1)
	want := store.History{Last: false, Correct: devices, Daily: map[int]int{day: devices, day + 1: 1}}
	if err != nil || !reflect.DeepEqual(h, want) {
		t.Fatalf("after JST midnight: %+v, %v", h, err)
	}
	if _, err := s.Record(ctx, first, "se-1-2", true, day); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Record(ctx, second, q, true, day); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Record(ctx, first, "missing", true, day); err == nil {
		t.Fatal("foreign key accepted an unknown question")
	}
	got, err := store.New(db).Progress(ctx, first)
	expected := store.Progress{
		q:        want,
		"se-1-2": {Last: true, Correct: 1, Daily: map[int]int{day: 1}},
	}
	if err != nil || !reflect.DeepEqual(got, expected) {
		t.Fatalf("expected account-scoped history, got %+v, %v", got, err)
	}

	t.Run("failed daily increment rolls back the latest verdict", func(t *testing.T) {
		const maxCount = 4294967295
		if _, err := db.ExecContext(ctx, "UPDATE question_daily SET attempt_count = ? WHERE user_id = CAST(? AS UNSIGNED)", maxCount, second); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Record(ctx, second, q, false, day); err == nil {
			t.Fatal("expected integer overflow")
		}
		got, err := s.Progress(ctx, second)
		want := store.Progress{q: {Last: true, Correct: 1, Daily: map[int]int{day: maxCount}}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("partial write or account leak: %+v, %v", got, err)
		}
	})

	for _, sub := range []string{"", "0", "1 ", "18446744073709551616"} {
		if _, err := s.Progress(ctx, sub); err == nil {
			t.Error("accepted invalid account")
		}
		if _, err := s.Record(ctx, sub, q, true, day); err == nil {
			t.Error("recorded invalid account")
		}
	}
	cancel()
	if _, err := s.Record(ctx, first, q, true, day); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled record: %v", err)
	}
	if _, err := s.Progress(ctx, first); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled read: %v", err)
	}
}
