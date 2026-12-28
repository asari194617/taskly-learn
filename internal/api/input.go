package api

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/asari194617/taskly-learn/internal/store"
)

// Allows a 500-character answer even when every character is JSON escaped.
const maxBodyBytes = 8192

var questionID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

type submission struct {
	questionID, answer, attemptID string
	answeredAt                    time.Time
}

func readAnswer(w http.ResponseWriter, r *http.Request) (submission, bool) {
	media, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	charset := params["charset"]
	if len(r.Header.Values("Content-Type")) != 1 || err != nil || media != "application/json" || (charset != "" && !strings.EqualFold(charset, "utf-8")) {
		return submission{}, false
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err != nil || !utf8.Valid(data) {
		return submission{}, false
	}

	// Decode keys explicitly: decoding into a struct would silently accept
	// duplicate fields and case-insensitive matches for the wire names.
	dec := json.NewDecoder(bytes.NewReader(data))
	if token, err := dec.Token(); err != nil || token != json.Delim('{') {
		return submission{}, false
	}
	fields := make(map[string]string, 4)
	for dec.More() {
		key, err := dec.Token()
		name, ok := key.(string)
		if err != nil || !ok || (name != "questionId" && name != "answer" && name != "attemptId" && name != "answeredAt") {
			return submission{}, false
		}
		if _, exists := fields[name]; exists {
			return submission{}, false
		}
		value, err := dec.Token()
		s, ok := value.(string)
		if err != nil || !ok {
			return submission{}, false
		}
		fields[name] = s
	}
	if token, err := dec.Token(); err != nil || token != json.Delim('}') {
		return submission{}, false
	}
	if _, err := dec.Token(); err != io.EOF {
		return submission{}, false
	}
	id, answer := fields["questionId"], fields["answer"]
	if !questionID.MatchString(id) || strings.TrimSpace(answer) == "" || utf8.RuneCountInString(answer) > 500 {
		return submission{}, false
	}
	for _, ch := range answer {
		if ch == utf8.RuneError || (unicode.IsControl(ch) && ch != '\n' && ch != '\r' && ch != '\t') {
			return submission{}, false
		}
	}
	if attemptID, supplied := fields["attemptId"]; supplied && !store.ValidAttemptID(attemptID) {
		return submission{}, false
	}
	input := submission{questionID: id, answer: strings.TrimSpace(answer), attemptID: fields["attemptId"]}
	if value, supplied := fields["answeredAt"]; supplied {
		timestamp, err := time.Parse(time.RFC3339Nano, value)
		if err != nil || timestamp.IsZero() || input.attemptID == "" {
			return submission{}, false
		}
		input.answeredAt = timestamp
	}
	return input, true
}
