package identity

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type credentials struct {
	Access, Refresh, Sub string
	Expires              int64
}

// Only return fixed errors. Upstream response bodies can contain personal
// data, and transport errors can contain URLs or request metadata.
func (s *Service) request(ctx context.Context, path, access string, form url.Values, result any) error {
	var body io.Reader
	method := http.MethodGet
	if form != nil {
		method = http.MethodPost
		form.Set("client_id", clientID)
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, issuer+path, body)
	if err != nil {
		return errUnavailable
	}
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	} else {
		req.Header.Set("Authorization", "Bearer "+access)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return errUnavailable
	}
	defer resp.Body.Close()
	if path == "/oauth/userinfo" && (resp.StatusCode == 401 || resp.StatusCode == 403) {
		return ErrUnauthorized
	}
	if result == nil {
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return errUnavailable
		}
		return nil
	}
	const limit = 16384
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || len(data) > limit {
		return errUnavailable
	}
	if resp.StatusCode != http.StatusOK {
		var response struct{ Error string }
		if resp.StatusCode == 400 && json.Unmarshal(data, &response) == nil && response.Error == "invalid_grant" {
			return ErrUnauthorized
		}
		return errUnavailable
	}
	if json.Unmarshal(data, result) != nil {
		return errUnavailable
	}
	return nil
}

func (s *Service) exchange(ctx context.Context, form url.Values) (credentials, error) {
	var tokens struct {
		Access    string `json:"access_token"`
		Refresh   string `json:"refresh_token"`
		TokenType string `json:"token_type"`
		Expires   int    `json:"expires_in"`
		Scope     string
	}
	now := time.Now().Unix()
	if err := s.request(ctx, "/oauth/token", "", form, &tokens); err != nil {
		return credentials{}, err
	}
	if tokens.Scope != scope || !strings.EqualFold(tokens.TokenType, "Bearer") || tokens.Expires <= 0 ||
		tokens.Access == "" || tokens.Refresh == "" || strings.ContainsAny(tokens.Access+tokens.Refresh, " \n\t\r") {
		return credentials{}, errUnavailable
	}
	return credentials{Access: tokens.Access, Refresh: tokens.Refresh, Expires: now + int64(min(tokens.Expires, 900))}, nil
}

func (s *Service) userinfo(ctx context.Context, access string) (User, error) {
	var claims struct{ Sub, Name, Email string }
	if err := s.request(ctx, "/oauth/userinfo", access, nil, &claims); err != nil {
		return User{}, err
	}
	if !validSub(claims.Sub) || claims.Email == "" {
		return User{}, errUnavailable
	}
	// Match Taskly Auth's lowercase normalization without additional Unicode
	// case-fold aliases, which may correspond to a different account.
	admin := strings.ToLower(claims.Email) == strings.ToLower(s.adminEmail) && (s.adminSub == "" || s.adminSub == claims.Sub)
	return User{Sub: claims.Sub, Name: claims.Name, Admin: admin}, nil
}

// Taskly Auth revokes the entire token family when given a refresh token.
func (s *Service) revoke(ctx context.Context, refresh string) error {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	return s.request(cleanup, "/oauth/revoke", "", url.Values{"token": {refresh}}, nil)
}
