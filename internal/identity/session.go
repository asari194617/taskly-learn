package identity

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"time"
)

const sessionQuery = "SELECT encrypted_tokens FROM learn_sessions WHERE id_hash = ? AND expires_at > UTC_TIMESTAMP(6)"
const lockSession = "SELECT encrypted_tokens FROM learn_sessions WHERE id_hash = ? FOR UPDATE"
const deleteSession = "DELETE FROM learn_sessions WHERE id_hash = ?"

func sessionID(r *http.Request) []byte {
	c := r.CookiesNamed(sessionCookie)
	if len(c) != 1 || len(c[0].Value) != 43 {
		return nil
	}
	if _, err := base64.RawURLEncoding.Strict().DecodeString(c[0].Value); err != nil {
		return nil
	}
	sum := sha256.Sum256([]byte(c[0].Value))
	return sum[:]
}

func (s *Service) read(row *sql.Row, id []byte) (credentials, error) {
	var ciphertext []byte
	var t credentials
	err := row.Scan(&ciphertext)
	if errors.Is(err, sql.ErrNoRows) {
		return credentials{}, ErrUnauthorized
	}
	if err != nil || !s.open(ciphertext, id, &t) {
		return credentials{}, errUnavailable
	}
	return t, nil
}

func (s *Service) Identity(ctx context.Context, r *http.Request) (User, error) {
	id := sessionID(r)
	if id == nil {
		return User{}, ErrUnauthorized
	}
	t, err := s.read(s.db.QueryRowContext(ctx, sessionQuery, id), id)
	if err != nil {
		return User{}, err
	}
	if t.Expires <= time.Now().Unix()+30 {
		t, err = s.rotate(ctx, id)
		if err != nil {
			return User{}, err
		}
	}
	user, err := s.userinfo(ctx, t.Access)
	if errors.Is(err, ErrUnauthorized) || err == nil && user.Sub != t.Sub {
		_, cleanupErr := s.endSession(ctx, r)
		s.reportUnavailable(ctx, cleanupErr)
		return User{}, ErrUnauthorized
	}
	return user, err
}

// Re-read under a row lock so only one instance consumes the refresh token.
// Store the new pair before contacting userinfo, even if the tab was closed.
func (s *Service) rotate(parent context.Context, id []byte) (credentials, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 10*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return credentials{}, errUnavailable
	}
	defer tx.Rollback()
	old, err := s.read(tx.QueryRowContext(ctx, sessionQuery+" FOR UPDATE", id), id)
	if err != nil {
		return credentials{}, err
	}
	if old.Expires > time.Now().Unix()+30 {
		return old, nil
	}
	fresh, err := s.exchange(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {old.Refresh}})
	if err != nil {
		// The provider may already have consumed the token on a network error.
		// Invalidate it before releasing the lock instead of risking family reuse.
		if _, deleteErr := tx.ExecContext(ctx, deleteSession, id); deleteErr != nil || tx.Commit() != nil {
			return credentials{}, errUnavailable
		}
		revokeErr := s.revoke(ctx, old.Refresh)
		if errors.Is(err, ErrUnauthorized) {
			s.reportUnavailable(parent, revokeErr)
		}
		return credentials{}, err
	}
	fresh.Sub = old.Sub
	_, err = tx.ExecContext(ctx, "UPDATE learn_sessions SET encrypted_tokens = ? WHERE id_hash = ?", s.seal(fresh, id), id)
	if err != nil || tx.Commit() != nil {
		_ = tx.Rollback()
		s.revoke(ctx, fresh.Refresh)
		return credentials{}, errUnavailable
	}
	return fresh, nil
}

// A failed upstream revocation should be reported, but does not undo a
// successful local logout or prevent the next login.
func (s *Service) endSession(ctx context.Context, r *http.Request) (ended bool, err error) {
	id := sessionID(r)
	if id == nil {
		return true, nil
	}
	// Use the same row lock as rotation so logout revokes the latest token.
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, errUnavailable
	}
	defer tx.Rollback()
	var ciphertext []byte
	err = tx.QueryRowContext(ctx, lockSession, id).Scan(&ciphertext)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	if err != nil {
		return false, errUnavailable
	}
	if _, err := tx.ExecContext(ctx, deleteSession, id); err != nil || tx.Commit() != nil {
		return false, errUnavailable
	}
	var t credentials
	if !s.open(ciphertext, id, &t) {
		return false, errUnavailable
	}
	return true, s.revoke(ctx, t.Refresh)
}
