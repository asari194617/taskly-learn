package api

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Allows a 500-character answer even when every character is JSON escaped.
const maxBodyBytes = 8192

var questionID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

func readAnswer(w http.ResponseWriter, r *http.Request) (string, string, bool) {
	media, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	charset := params["charset"]
	if len(r.Header.Values("Content-Type")) != 1 || err != nil || media != "application/json" || (charset != "" && !strings.EqualFold(charset, "utf-8")) {
		return "", "", false
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err != nil || !utf8.Valid(data) {
		return "", "", false
	}

	// Decode keys explicitly: decoding into a struct would silently accept
	// duplicate fields and case-insensitive matches for the wire names.
	dec := json.NewDecoder(bytes.NewReader(data))
	if token, err := dec.Token(); err != nil || token != json.Delim('{') {
		return "", "", false
	}
	fields := make(map[string]string, 2)
	for dec.More() {
		key, err := dec.Token()
		name, ok := key.(string)
		if err != nil || !ok || (name != "questionId" && name != "answer") {
			return "", "", false
		}
		if _, exists := fields[name]; exists {
			return "", "", false
		}
		value, err := dec.Token()
		s, ok := value.(string)
		if err != nil || !ok {
			return "", "", false
		}
		fields[name] = s
	}
	if token, err := dec.Token(); err != nil || token != json.Delim('}') {
		return "", "", false
	}
	if _, err := dec.Token(); err != io.EOF {
		return "", "", false
	}
	id, answer := fields["questionId"], fields["answer"]
	if !questionID.MatchString(id) || strings.TrimSpace(answer) == "" || utf8.RuneCountInString(answer) > 500 {
		return "", "", false
	}
	for _, ch := range answer {
		if ch == utf8.RuneError || (unicode.IsControl(ch) && ch != '\n' && ch != '\r' && ch != '\t') {
			return "", "", false
		}
	}
	return id, strings.TrimSpace(answer), true
}
