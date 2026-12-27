// Package identity implements Taskly Learn's server-side OAuth public client.
package identity

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	issuer        = "https://taskly-auth-api.iy0306.com"
	clientID      = "taskly-learn"
	callbackURL   = "https://learn.taskly.iy0306.com/auth/callback"
	scope         = "taskly:login"
	flowCookie    = "__Host-learn_flow"
	sessionCookie = "__Secure-learn_session"
	flowLife      = 10 * time.Minute
	sessionLife   = 30 * 24 * time.Hour
	loginError    = "/login?error=auth"
)

var (
	ErrUnauthorized = errors.New("authentication required")
	errUnavailable  = errors.New("identity unavailable")
)

type User struct {
	Sub   string `json:"sub"`
	Name  string `json:"name"`
	Admin bool   `json:"admin"`
}

type Service struct {
	db                   *sql.DB
	client               *http.Client
	aead                 cipher.AEAD
	adminEmail, adminSub string
	reportFailure        func(error)
}

func New(db *sql.DB, reportFailure func(error)) (*Service, error) {
	key, err := hex.DecodeString(os.Getenv("LEARN_SESSION_KEY"))
	if err != nil || len(key) != 32 {
		return nil, errors.New("LEARN_SESSION_KEY must have 64 hexadecimal characters")
	}
	email := strings.TrimSpace(os.Getenv("LEARN_ADMIN_EMAIL"))
	sub := strings.TrimSpace(os.Getenv("LEARN_ADMIN_SUB"))
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email {
		return nil, errors.New("invalid LEARN_ADMIN_EMAIL")
	}
	if (sub != "" || os.Getenv("APP_ENV") == "production") && !validSub(sub) {
		return nil, errors.New("invalid LEARN_ADMIN_SUB")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, errUnavailable
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, errUnavailable
	}
	return &Service{
		db: db, aead: aead, adminEmail: email, adminSub: sub,
		reportFailure: reportFailure,
		client: &http.Client{
			Timeout:       4 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

func validSub(s string) bool {
	id, err := strconv.ParseUint(s, 10, 64)
	return err == nil && id != 0 && strconv.FormatUint(id, 10) == s
}

func randomToken() string {
	var raw [32]byte
	rand.Read(raw[:])
	return base64.RawURLEncoding.EncodeToString(raw[:])
}

func (s *Service) seal(data any, binding []byte) []byte {
	// Both payloads contain only strings, booleans and Unix timestamps.
	raw, _ := json.Marshal(data)
	return s.aead.Seal(nil, nil, raw, binding)
}

func (s *Service) open(ciphertext, binding []byte, dst any) bool {
	data, err := s.aead.Open(nil, nil, ciphertext, binding)
	return err == nil && json.Unmarshal(data, dst) == nil
}

func cookie(w http.ResponseWriter, name, value string, life time.Duration) {
	c := http.Cookie{Name: name, Value: value, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: int(life / time.Second)}
	if name == sessionCookie {
		c.Domain = "learn.taskly.iy0306.com"
	}
	if value == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, &c)
}

func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	dest := loginError
	var err error
	switch r.URL.Path {
	case "/auth/start":
		if r.Method != http.MethodGet {
			methodError(w, http.MethodGet)
			return
		}
		dest = s.start(w, r)
	case "/auth/callback":
		if r.Method != http.MethodGet {
			methodError(w, http.MethodGet)
			return
		}
		dest, err = s.callback(w, r)
	case "/auth/logout":
		if r.Method != http.MethodPost {
			methodError(w, http.MethodPost)
			return
		}
		cookie(w, flowCookie, "", 0)
		cookie(w, sessionCookie, "", 0)
		var ended bool
		ended, err = s.endSession(r.Context(), r)
		if ended {
			dest = "/login"
		}
	default:
		w.WriteHeader(http.StatusNotFound)
		return
	}
	s.reportUnavailable(r.Context(), err)
	w.Header().Set("Location", dest)
	w.WriteHeader(http.StatusSeeOther)
}

// Report failures hidden behind a redirect or an authentication rejection.
// The API already reports errors that propagate as service failures.
func (s *Service) reportUnavailable(ctx context.Context, err error) {
	if errors.Is(err, errUnavailable) && ctx.Err() != context.Canceled && s.reportFailure != nil {
		s.reportFailure(errors.New("identity_failed"))
	}
}

func methodError(w http.ResponseWriter, method string) {
	w.Header().Set("Allow", method)
	w.WriteHeader(http.StatusMethodNotAllowed)
}

type flow struct {
	State, Verifier string
	Admin           bool
	Expiry          int64
}

func (s *Service) readFlow(r *http.Request) (flow, bool) {
	var f flow
	c := r.CookiesNamed(flowCookie)
	if len(c) != 1 || len(c[0].Value) > 2048 {
		return flow{}, false
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(c[0].Value)
	if err != nil || !s.open(raw, []byte(flowCookie), &f) || time.Now().Unix() >= f.Expiry {
		return flow{}, false
	}
	return f, true
}

func (s *Service) start(w http.ResponseWriter, r *http.Request) string {
	q := r.URL.Query()
	admin := q.Get("returnTo") == "admin"
	if q.Get("restart") == "1" {
		if prev, ok := s.readFlow(r); ok {
			admin = admin || prev.Admin
		}
	}
	f := flow{State: randomToken(), Verifier: randomToken(), Admin: admin, Expiry: time.Now().Add(flowLife).Unix()}
	value := base64.RawURLEncoding.EncodeToString(s.seal(f, []byte(flowCookie)))
	cookie(w, flowCookie, value, flowLife)
	challenge := sha256.Sum256([]byte(f.Verifier))
	params := url.Values{
		"response_type":         {"code"},
		"scope":                 {scope},
		"client_id":             {clientID},
		"redirect_uri":          {callbackURL},
		"state":                 {f.State},
		"code_challenge_method": {"S256"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(challenge[:])},
	}
	return issuer + "/oauth/authorize?" + params.Encode()
}

func (s *Service) callback(w http.ResponseWriter, r *http.Request) (string, error) {
	f, ok := s.readFlow(r)
	q, err := url.ParseQuery(r.URL.RawQuery)
	if !ok || err != nil || len(q["state"]) != 1 || subtle.ConstantTimeCompare([]byte(f.State), []byte(q.Get("state"))) != 1 {
		return loginError, nil
	}
	cookie(w, flowCookie, "", 0)
	if len(q["iss"]) != 1 || q.Get("iss") != issuer || q.Has("error") ||
		len(q["code"]) != 1 || q.Get("code") == "" || len(q.Get("code")) > 2048 {
		return loginError, nil
	}
	ctx := r.Context()
	t, err := s.exchange(ctx, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {q.Get("code")},
		"code_verifier": {f.Verifier},
		"redirect_uri":  {callbackURL},
	})
	if err != nil {
		return loginError, err
	}
	user, err := s.userinfo(ctx, t.Access)
	if err != nil {
		if revokeErr := s.revoke(ctx, t.Refresh); revokeErr != nil {
			return loginError, revokeErr
		}
		return loginError, err
	}
	ended, cleanupErr := s.endSession(ctx, r)
	if !ended {
		s.revoke(ctx, t.Refresh)
		return loginError, cleanupErr
	}
	t.Sub = user.Sub
	id := randomToken()
	digest := sha256.Sum256([]byte(id))
	_, err = s.db.ExecContext(ctx, `INSERT INTO learn_sessions(id_hash, encrypted_tokens, expires_at) VALUES (?, ?, ?)`,
		digest[:], s.seal(t, digest[:]), time.Now().UTC().Add(sessionLife))
	if err != nil {
		s.revoke(ctx, t.Refresh)
		return loginError, errUnavailable
	}
	cookie(w, sessionCookie, id, sessionLife)
	if _, err := s.db.ExecContext(ctx, `DELETE FROM learn_sessions WHERE expires_at <= UTC_TIMESTAMP(6) LIMIT 100`); err != nil {
		cleanupErr = errUnavailable
	}
	if f.Admin {
		return "/admin", cleanupErr
	}
	return "/", cleanupErr
}
