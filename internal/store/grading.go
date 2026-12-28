package store

import (
	"context"
	"database/sql"
	"errors"
)

const gradeCutoff = `UTC_TIMESTAMP(6) - INTERVAL 30 DAY`

const cachedGradeSQL = `
SELECT correct FROM grading_cache
WHERE fingerprint = ? AND created_at > ` + gradeCutoff

func (s *Store) CachedGrade(ctx context.Context, key [32]byte) (correct, found bool, err error) {
	err = s.db.QueryRowContext(ctx, cachedGradeSQL, key[:]).Scan(&correct)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	return correct, err == nil, err
}

// Keep the first unexpired verdict if multiple requests grade the same input.
const saveGradeSQL = `
INSERT INTO grading_cache (fingerprint, correct, created_at)
VALUES (?, ?, UTC_TIMESTAMP(6)) AS new_grade
ON DUPLICATE KEY UPDATE
    correct = IF(grading_cache.created_at <= ` + gradeCutoff + `, new_grade.correct, grading_cache.correct),
    created_at = IF(grading_cache.created_at <= ` + gradeCutoff + `, new_grade.created_at, grading_cache.created_at)`

const pruneGradesSQL = `
DELETE FROM grading_cache WHERE created_at <= ` + gradeCutoff + `
ORDER BY created_at LIMIT 16`

func (s *Store) SaveGrade(ctx context.Context, key [32]byte, correct bool) error {
	if _, err := s.db.ExecContext(ctx, saveGradeSQL, key[:], correct); err != nil {
		return err
	}
	// Expired entries are already excluded from reads. Prune in bounded batches.
	_, _ = s.db.ExecContext(ctx, pruneGradesSQL)
	return nil
}
