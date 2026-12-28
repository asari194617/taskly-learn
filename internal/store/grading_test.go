package store

import (
	"crypto/rand"
	"database/sql"
	"os"
	"testing"
)

func TestIntegrationGradingCache(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_DSN")
	if dsn == "" {
		t.Skip("TEST_DATABASE_DSN not set")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal("invalid TEST_DATABASE_DSN")
	}
	defer db.Close()
	ctx := t.Context()
	var key, expired [32]byte
	rand.Read(key[:])
	rand.Read(expired[:])
	defer db.Exec("DELETE FROM grading_cache WHERE fingerprint IN (?, ?)", key[:], expired[:])

	s := New(db)
	if _, found, err := s.CachedGrade(ctx, key); found || err != nil {
		t.Fatalf("initial cache miss = %v, %v", found, err)
	}
	if err := s.SaveGrade(ctx, key, false); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveGrade(ctx, key, true); err != nil {
		t.Fatal(err)
	}
	if ok, found, err := New(db).CachedGrade(ctx, key); ok || !found || err != nil {
		t.Fatalf("first verdict must survive a duplicate write: %v, %v, %v", ok, found, err)
	}
	if err := s.SaveGrade(ctx, expired, true); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE grading_cache SET created_at = UTC_TIMESTAMP(6) - INTERVAL 31 DAY
WHERE fingerprint IN (?, ?)`, key[:], expired[:]); err != nil {
		t.Fatal(err)
	}
	if _, found, err := s.CachedGrade(ctx, key); found || err != nil {
		t.Fatalf("expired cache miss = %v, %v", found, err)
	}
	if err := s.SaveGrade(ctx, key, true); err != nil {
		t.Fatal(err)
	}
	if ok, found, err := s.CachedGrade(ctx, key); !ok || !found || err != nil {
		t.Fatalf("expired verdict should be replaced: %v, %v, %v", ok, found, err)
	}
	var pruned int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM grading_cache WHERE fingerprint = ?", expired[:]).Scan(&pruned); err != nil || pruned != 0 {
		t.Fatalf("expired verdict should be pruned: %d, %v", pruned, err)
	}
}
