package integration

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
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
			if _, err := db.Exec("DELETE FROM question_progress WHERE user_id = CAST(CAST(? AS CHAR) AS UNSIGNED)", sub); err != nil {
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
				h, err := s.Record(ctx, first, q, store.Attempt{Correct: true}, day)
				results <- result{h.History, err}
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

	h, err := s.Record(ctx, first, q, store.Attempt{Correct: false}, day+1)
	want := store.History{Last: false, Correct: devices, Daily: map[int]int{day: devices, day + 1: 1}}
	if err != nil || !reflect.DeepEqual(h.History, want) {
		t.Fatalf("after JST midnight: %+v, %v", h, err)
	}
	if _, err := s.Record(ctx, first, "se-1-2", store.Attempt{Correct: true}, day); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Record(ctx, second, q, store.Attempt{Correct: true}, day); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Record(ctx, first, "missing", store.Attempt{Correct: true}, day); err == nil {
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
		if _, err := db.ExecContext(ctx, "UPDATE question_daily SET attempt_count = ? WHERE user_id = CAST(CAST(? AS CHAR) AS UNSIGNED)", maxCount, second); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Record(ctx, second, q, store.Attempt{Correct: false}, day); err == nil {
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
		if _, err := s.Record(ctx, sub, q, store.Attempt{Correct: true}, day); err == nil {
			t.Error("recorded invalid account")
		}
	}
	cancel()
	if _, err := s.Record(ctx, first, q, store.Attempt{Correct: true}, day); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled record: %v", err)
	}
	if _, err := s.Progress(ctx, first); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled read: %v", err)
	}
}

func TestIntegrationConcurrentAttempt(t *testing.T) {
	_, db := start(t, originToken)
	s := store.New(db)
	ctx := t.Context()
	const secondSub = "18446744073709551609"
	const q = "se-1-1"
	const day = 20814
	a := store.Attempt{ID: "5f2d763b-2cb0-4eed-a983-f35ef6853943", Correct: true, Method: "exact"}
	if progress, err := s.Progress(ctx, secondSub); err != nil || len(progress) != 0 {
		t.Fatal("expected unused test account", err)
	}
	defer db.Exec("DELETE FROM question_progress WHERE user_id=CAST(CAST(? AS CHAR) AS UNSIGNED)", secondSub)
	const devices = 12
	type result struct {
		receipt store.Receipt
		err     error
	}
	ready := make(chan struct{})
	results := make(chan result, devices)
	for range devices {
		go func() {
			<-ready
			receipt, err := s.Record(ctx, testSub, q, a, day)
			results <- result{receipt, err}
		}()
	}
	close(ready)
	winners := 0
	for range devices {
		r := <-results
		if r.err != nil || r.receipt.Attempt != a || r.receipt.History.Correct != 1 || r.receipt.History.Daily[day] != 1 {
			t.Errorf("inconsistent receipt: %+v, %v", r.receipt, r.err)
		}
		if !r.receipt.Replayed {
			winners++
		}
	}
	if winners != 1 {
		t.Fatal("expected one commit", winners)
	}
	for _, scope := range []struct{ sub, q string }{{testSub, "se-1-2"}, {secondSub, q}} {
		got, err := s.Record(ctx, scope.sub, scope.q, a, day)
		if err != nil || got.Replayed || got.History.Correct != 1 {
			t.Fatal("attempt IDs leaked across scopes", got, err)
		}
	}
	// Force a failure *after* inserting a new receipt, then retry it.
	if _, err := db.Exec("UPDATE question_daily SET attempt_count=4294967295 WHERE user_id=CAST(CAST(? AS CHAR) AS UNSIGNED)", secondSub); err != nil {
		t.Fatal(err)
	}
	b := store.Attempt{ID: "5f2d763b-2cb0-4eed-a983-f35ef6853944", Method: "reject"}
	if _, err := s.Record(ctx, secondSub, q, b, day); err == nil {
		t.Fatal("expected integer overflow")
	}
	if _, err := s.Replay(ctx, secondSub, q, b.ID); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("receipt committed without progress", err)
	}
	got, err := s.Record(ctx, secondSub, q, b, day+1)
	if err != nil || got.Replayed || got.History.Last || got.History.Correct != 1 || got.History.Daily[day+1] != 1 {
		t.Fatal(got, err)
	}
	got, err = s.Record(ctx, secondSub, q, a, day+1)
	if err != nil || !got.Replayed || !got.Correct || got.History.Last || got.History.Correct != 1 || got.History.Daily[day+1] != 1 {
		t.Fatal(got, err)
	}
}

func TestIntegrationAttemptPruningIsBounded(t *testing.T) {
	_, db := start(t, originToken)
	s := store.New(db)
	ctx := t.Context()
	const question = "se-1-1"
	const day = 20814
	const liveID = "5f2d763b-2cb0-4eed-a983-f35ef6853943"
	if _, err := s.Record(ctx, testSub, question, store.Attempt{ID: liveID, Correct: true, Method: "exact"}, day); err != nil {
		t.Fatal(err)
	}
	// Seed receipt timestamps without changing the real learning history.
	const seed = `
INSERT INTO question_attempts (user_id, question_id, attempt_id, correct, method, created_at)
VALUES (?, ?, UNHEX(REPLACE(?, '-', '')), 1, 'exact', TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP(6)))`
	const delayedID = "5f2d763b-2cb0-4eed-a983-f35ef6853946"
	if _, err := db.ExecContext(ctx, seed, testSub, question, delayedID, -7*24); err != nil {
		t.Fatal(err)
	}
	expired := make([]string, 17)
	for i := range expired {
		expired[i] = fmt.Sprintf("b78c77a1-0e30-4600-a932-%012x", i)
		if _, err := db.ExecContext(ctx, seed, testSub, question, expired[i], -9*24-i); err != nil {
			t.Fatal(err)
		}
	}

	if _, err := s.Record(ctx, testSub, question, store.Attempt{ID: "5f2d763b-2cb0-4eed-a983-f35ef6853944", Method: "reject"}, day+1); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Replay(ctx, testSub, question, delayedID); err != nil || !got.Replayed {
		t.Fatalf("receipt must survive the offline sync window, got %+v, %v", got, err)
	}
	for _, id := range expired[1:] {
		if _, err := s.Replay(ctx, testSub, question, id); !errors.Is(err, sql.ErrNoRows) {
			t.Errorf("old receipt %s should have been pruned, got %v", id, err)
		}
	}
	if got, err := s.Replay(ctx, testSub, question, expired[0]); err != nil || !got.Replayed {
		t.Fatalf("the newest expired receipt should survive the first batch, got %+v, %v", got, err)
	}

	if _, err := s.Record(ctx, testSub, question, store.Attempt{ID: "5f2d763b-2cb0-4eed-a983-f35ef6853945", Method: "reject"}, day+1); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Replay(ctx, testSub, question, expired[0]); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("second batch did not prune the remaining receipt: %v", err)
	}
	live, err := s.Replay(ctx, testSub, question, liveID)
	want := store.History{Last: false, Correct: 1, Daily: map[int]int{day: 1, day + 1: 2}}
	if err != nil || !live.Replayed || !live.Correct || live.Method != "exact" || !reflect.DeepEqual(live.History, want) {
		t.Fatalf("pruning lost a live verdict or changed progress: %+v, %v", live, err)
	}
}
