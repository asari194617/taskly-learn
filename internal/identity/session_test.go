package identity

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

func withSession() *http.Request {
	r := httptest.NewRequest("GET", "/", nil)
	r.AddCookie(&http.Cookie{Name: sessionCookie, Value: randomToken()})
	return r
}

func sessionRows(raw []byte) *sqlmock.Rows {
	return sqlmock.NewRows([]string{"encrypted_tokens"}).AddRow(raw)
}

func expectSessionDeletion(m sqlmock.Sqlmock, id, raw []byte, deleteErr error) {
	m.ExpectBegin()
	m.ExpectQuery(regexp.QuoteMeta(lockSession)).WithArgs(id).WillReturnRows(sessionRows(raw))
	remove := m.ExpectExec(regexp.QuoteMeta(deleteSession)).WithArgs(id)
	if deleteErr != nil {
		remove.WillReturnError(deleteErr)
		m.ExpectRollback()
		return
	}
	remove.WillReturnResult(sqlmock.NewResult(0, 1))
	m.ExpectCommit()
}

func TestSessionValidation(t *testing.T) {
	s, m := withDB(t)
	r := httptest.NewRequest("GET", "/", nil)
	if _, err := s.Identity(t.Context(), r); err != ErrUnauthorized {
		t.Error(err)
	}
	r.AddCookie(&http.Cookie{Name: sessionCookie, Value: strings.Repeat("!", 43)})
	if _, err := s.Identity(t.Context(), r); err != ErrUnauthorized {
		t.Error(err)
	}
	r = withSession()
	id := sessionID(r)
	m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnError(sql.ErrNoRows)
	if _, err := s.Identity(t.Context(), r); err != ErrUnauthorized {
		t.Error(err)
	}
	m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnError(errors.New("private"))
	if _, err := s.Identity(t.Context(), r); err != errUnavailable {
		t.Error(err)
	}
	raw := s.seal(credentials{}, []byte("other session"))
	m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnRows(sessionRows(raw))
	if _, err := s.Identity(t.Context(), r); err != errUnavailable {
		t.Error(err)
	}
}

func TestSessionIdentity(t *testing.T) {
	for _, tc := range []struct {
		name, adminSub, info string
		status               int
		admin                bool
		want                 error
	}{
		{"admin", "42", userJSON, 200, true, nil},
		{"case", "", strings.Replace(userJSON, "admin@", "ADMIN@", 1), 200, true, nil},
		{"Unicode alias", "", strings.Replace(userJSON, "test", "teſt", 1), 200, false, nil},
		{"owner changed", "42", strings.Replace(userJSON, "admin@", "other@", 1), 200, false, nil},
		{"different pin", "45", userJSON, 200, false, nil},
		{"email only", "", userJSON, 200, true, nil},
		{"subject changed", "", strings.Replace(userJSON, "42", "43", 1), 200, false, ErrUnauthorized},
		{"revoked", "", userJSON, 401, false, ErrUnauthorized},
		{"outage", "", userJSON, 500, false, errUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m := withDB(t)
			s.reportFailure = failureReporter(t, 0)
			s.adminSub = tc.adminSub
			r := withSession()
			id := sessionID(r)
			raw := s.seal(credentials{Access: "access", Refresh: "refresh", Sub: "42", Expires: time.Now().Unix() + 60}, id)
			m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnRows(sessionRows(raw))
			if tc.want == ErrUnauthorized {
				expectSessionDeletion(m, id, raw, nil)
			}
			revoked := false
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/oauth/revoke" {
					revoked = r.PostForm.Get("token") == "refresh"
					return
				}
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.info)
			})
			u, err := s.Identity(t.Context(), r)
			if err != tc.want || u.Admin != tc.admin || revoked != (err == ErrUnauthorized) || err == nil && (u.Sub != "42" || u.Name != "Student") {
				t.Fatalf("unexpected authentication outcome %v", err)
			}
		})
	}
}

func TestRejectedSessionCleanup(t *testing.T) {
	for _, tc := range []struct {
		name                                   string
		subjectChanged, deleteFailed, canceled bool
		failures                               int
	}{
		{"user revoked, delete failed", false, true, false, 1},
		{"subject changed, revocation failed", true, false, false, 1},
		{"disconnected during revocation", false, false, true, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m := withDB(t)
			s.reportFailure = failureReporter(t, tc.failures)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			r := withSession().WithContext(ctx)
			id := sessionID(r)
			raw := s.seal(credentials{Access: "a", Refresh: "r", Sub: "43", Expires: time.Now().Unix() + 60}, id)
			m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnRows(sessionRows(raw))
			var deleteErr error
			if tc.deleteFailed {
				deleteErr = errors.New("private database failure")
			}
			expectSessionDeletion(m, id, raw, deleteErr)
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/oauth/userinfo":
					if tc.subjectChanged {
						_, _ = io.WriteString(w, userJSON)
					} else {
						w.WriteHeader(401)
					}
				case "/oauth/revoke":
					if tc.canceled {
						cancel()
					}
					w.WriteHeader(503)
				default:
					t.Error("unexpected request")
				}
			})
			if _, err := s.Identity(ctx, r); err != ErrUnauthorized {
				t.Errorf("got %v, expected authentication rejection", err)
			}
		})
	}
}

func TestRefresh(t *testing.T) {
	for _, tc := range []struct {
		name     string
		want     error
		failures int
	}{
		{"ok", nil, 0}, {"already rotated", nil, 0}, {"invalid grant", ErrUnauthorized, 0},
		{"outage", errUnavailable, 0}, {"write failed", errUnavailable, 0}, {"expired", ErrUnauthorized, 0},
		{"invalid grant, revoke failed", ErrUnauthorized, 1}, {"invalid grant, disconnected", ErrUnauthorized, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, m := withDB(t)
			s.reportFailure = failureReporter(t, tc.failures)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			r := withSession().WithContext(ctx)
			id := sessionID(r)
			old := credentials{Access: "a", Refresh: "r", Sub: "42", Expires: time.Now().Unix() + 30}
			m.ExpectQuery(regexp.QuoteMeta(sessionQuery)).WithArgs(id).WillReturnRows(sessionRows(s.seal(old, id)))
			m.ExpectBegin()
			lock := m.ExpectQuery(regexp.QuoteMeta(sessionQuery + " FOR UPDATE")).WithArgs(id)
			if tc.name == "expired" {
				lock.WillReturnError(sql.ErrNoRows)
				m.ExpectRollback()
			} else {
				if tc.name == "already rotated" {
					old.Access = "new-access"
					old.Expires += 900
				}
				lock.WillReturnRows(sessionRows(s.seal(old, id)))
				switch tc.name {
				case "already rotated":
					m.ExpectRollback()
				case "invalid grant", "invalid grant, revoke failed", "invalid grant, disconnected", "outage":
					m.ExpectExec("DELETE FROM learn_sessions").WithArgs(id).WillReturnResult(sqlmock.NewResult(0, 1))
					m.ExpectCommit()
				case "write failed":
					m.ExpectExec("UPDATE learn_sessions").WillReturnError(sql.ErrConnDone)
					m.ExpectRollback()
				default:
					m.ExpectExec("UPDATE learn_sessions").WithArgs(sqlmock.AnyArg(), id).WillReturnResult(sqlmock.NewResult(0, 1))
					m.ExpectCommit()
				}
			}
			s.mock(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/oauth/token":
					if tc.name == "already rotated" || r.PostForm.Get("grant_type") != "refresh_token" || r.PostForm.Get("refresh_token") != "r" {
						t.Error("unexpected refresh")
					}
					if strings.HasPrefix(tc.name, "invalid grant") {
						w.WriteHeader(400)
						_, _ = io.WriteString(w, `{"error":"invalid_grant"}`)
						return
					}
					if tc.name == "outage" {
						w.WriteHeader(503)
						return
					}
					_, _ = io.WriteString(w, tokenJSON)
				case "/oauth/userinfo":
					if r.Header.Get("Authorization") != "Bearer new-access" {
						t.Error("rotation failed")
					}
					_, _ = io.WriteString(w, userJSON)
				case "/oauth/revoke":
					if tc.want == nil {
						t.Error("unexpected revoke")
					}
					if tc.name == "invalid grant, disconnected" {
						cancel()
					}
					if tc.name != "invalid grant" {
						w.WriteHeader(503)
					}
				}
			})
			if _, err := s.Identity(ctx, r); err != tc.want {
				t.Errorf("got %v", err)
			}
		})
	}
}
