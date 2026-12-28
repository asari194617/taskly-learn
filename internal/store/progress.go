package store

import (
	"context"
	"database/sql"
	"errors"
	"regexp"
	"strconv"

	"github.com/go-sql-driver/mysql"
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
WHERE p.user_id = CAST(CAST(? AS CHAR) AS UNSIGNED)`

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
	// Keep the parameter as text until the unsigned cast. MySQL otherwise
	// infers a signed parameter for CAST(? AS UNSIGNED) in a prepared statement.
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

// An attempt ID is supplied only by clients that can reuse it on retry.
type Attempt struct {
	ID      string
	Correct bool
	Method  string
}

type Receipt struct {
	Attempt
	History  History
	Replayed bool
}

var attemptIDPattern = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$`)

func ValidAttemptID(id string) bool { return attemptIDPattern.MatchString(id) }

const attemptSQL = `
SELECT correct, method FROM question_attempts
WHERE user_id = CAST(CAST(? AS CHAR) AS UNSIGNED) AND question_id = ? AND attempt_id = UNHEX(REPLACE(?, '-', ''))`

const insertAttemptSQL = `
INSERT INTO question_attempts (user_id, question_id, attempt_id, correct, method, created_at)
VALUES (?, ?, UNHEX(REPLACE(?, '-', '')), ?, ?, UTC_TIMESTAMP(6))`

const pruneAttemptsSQL = `
DELETE FROM question_attempts WHERE created_at < UTC_TIMESTAMP(6) - INTERVAL 8 DAY
ORDER BY created_at LIMIT 16`

type querier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func historyFor(ctx context.Context, db querier, sub, questionID string) (History, error) {
	progress, err := readProgress(db.QueryContext(ctx, progressSQL+" AND p.question_id = ?", sub, questionID))
	if err != nil {
		return History{}, err
	}
	history, ok := progress[questionID]
	if !ok {
		return History{}, sql.ErrNoRows
	}
	return history, nil
}

// Replay avoids a second provider call after a lost response. A later answer
// on another device may have changed the history since the original grade.
func (s *Store) Replay(ctx context.Context, sub, questionID, id string) (Receipt, error) {
	if !validSubject(sub) || !questionIDPattern.MatchString(questionID) || !ValidAttemptID(id) {
		return Receipt{}, errors.New("invalid attempt key")
	}
	attempt := Attempt{ID: id}
	err := s.db.QueryRowContext(ctx, attemptSQL, sub, questionID, id).Scan(&attempt.Correct, &attempt.Method)
	if err != nil {
		return Receipt{}, err
	}
	history, err := historyFor(ctx, s.db, sub, questionID)
	if err != nil {
		return Receipt{}, err
	}
	return Receipt{Attempt: attempt, History: history, Replayed: true}, nil
}

// Record serializes on the progress row even on the first attempt. Two
// requests may both miss Replay, but only the first receipt can commit.
func (s *Store) Record(ctx context.Context, sub, questionID string, a Attempt, day int) (Receipt, error) {
	if !validSubject(sub) || !questionIDPattern.MatchString(questionID) || day < 0 || day > 99999999 || (a.ID != "" && !ValidAttemptID(a.ID)) {
		return Receipt{}, errors.New("invalid progress key")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Receipt{}, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, recordSQL, sub, questionID, a.Correct, a.Correct); err != nil {
		return Receipt{}, err
	}
	if a.ID != "" {
		if _, err := tx.ExecContext(ctx, insertAttemptSQL, sub, questionID, a.ID, a.Correct, a.Method); err != nil {
			var duplicate *mysql.MySQLError
			if errors.As(err, &duplicate) && duplicate.Number == 1062 {
				// Undo the speculative increment before reading the winner.
				if err := tx.Rollback(); err != nil {
					return Receipt{}, err
				}
				return s.Replay(ctx, sub, questionID, a.ID)
			}
			return Receipt{}, err
		}
	}
	if _, err := tx.ExecContext(ctx, dailySQL, sub, questionID, day); err != nil {
		return Receipt{}, err
	}
	history, err := historyFor(ctx, tx, sub, questionID)
	if err != nil {
		return Receipt{}, err
	}
	if err := tx.Commit(); err != nil {
		return Receipt{}, err
	}
	// Bounded, indexed housekeeping must not roll back a successful grade.
	if a.ID != "" {
		_, _ = s.db.ExecContext(ctx, pruneAttemptsSQL)
	}
	return Receipt{Attempt: a, History: history}, nil
}
