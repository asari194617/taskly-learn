package store

import (
	"context"
	"database/sql"
	"errors"
	"regexp"
	"strconv"
)

type Progress map[string]History

// Daily counts all attempts, keyed by JST calendar day since 1970-01-01.
type History struct {
	Last    bool        `json:"last"`
	Correct int         `json:"correct"`
	Daily   map[int]int `json:"daily"`
}

var questionIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

func validSubject(sub string) bool {
	id, err := strconv.ParseUint(sub, 10, 64)
	return err == nil && id > 0 && strconv.FormatUint(id, 10) == sub
}

const progressSQL = `
SELECT p.question_id, p.last_correct, p.correct_count, d.epoch_day, d.attempt_count
FROM question_progress AS p
JOIN question_daily AS d ON d.user_id = p.user_id AND d.question_id = p.question_id
WHERE p.user_id = CAST(? AS UNSIGNED)`

const recordSQL = `
INSERT INTO question_progress (user_id, question_id, last_correct, correct_count)
VALUES (?, ?, ?, ?)
ON DUPLICATE KEY UPDATE last_correct = VALUES(last_correct),
    correct_count = correct_count + VALUES(correct_count)`

const dailySQL = `
INSERT INTO question_daily (user_id, question_id, epoch_day, attempt_count)
VALUES (?, ?, ?, 1)
ON DUPLICATE KEY UPDATE attempt_count = attempt_count + 1`

func (s *Store) Progress(ctx context.Context, sub string) (Progress, error) {
	if !validSubject(sub) {
		return nil, errors.New("invalid account ID")
	}
	// An explicit unsigned cast avoids lossy numeric comparisons for large IDs.
	return readProgress(s.db.QueryContext(ctx, progressSQL, sub))
}

func readProgress(rows *sql.Rows, err error) (Progress, error) {
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	progress := make(Progress)
	for rows.Next() {
		var id string
		var h History
		var day, count int
		if err := rows.Scan(&id, &h.Last, &h.Correct, &day, &count); err != nil {
			return nil, err
		}
		h.Daily = progress[id].Daily
		if h.Daily == nil {
			h.Daily = make(map[int]int)
		}
		h.Daily[day] = count
		progress[id] = h
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return progress, nil
}

// Record takes the per-account/question row lock first, including on the
// first attempt. Concurrent devices increment counters in the database and
// each receives the history as of its own commit.
func (s *Store) Record(ctx context.Context, sub, questionID string, correct bool, day int) (History, error) {
	if !validSubject(sub) || !questionIDPattern.MatchString(questionID) || day < 0 || day > 99999999 {
		return History{}, errors.New("invalid progress key")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return History{}, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, recordSQL, sub, questionID, correct, correct); err != nil {
		return History{}, err
	}
	if _, err := tx.ExecContext(ctx, dailySQL, sub, questionID, day); err != nil {
		return History{}, err
	}
	progress, err := readProgress(tx.QueryContext(ctx, progressSQL+" AND p.question_id = ?", sub, questionID))
	if err != nil {
		return History{}, err
	}
	history, ok := progress[questionID]
	if !ok {
		return History{}, sql.ErrNoRows
	}
	if err := tx.Commit(); err != nil {
		return History{}, err
	}
	return history, nil
}
