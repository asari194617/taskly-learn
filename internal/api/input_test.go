package api

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestInputBoundaries(t *testing.T) {
	maxID := strings.Repeat("a", 64)
	padded := sample + strings.Repeat(" ", maxBodyBytes-len(sample))
	for _, tc := range []struct{ body, id, answer string }{
		{padded, "se-1-1", "Iron is hard."},
		{`{"answer":"A","questionId":"_"}`, "_", "A"},
		{`{"answer":"\tA\nB\r","questionId":"ABC-123"}`, "ABC-123", "A\nB"},
		{fmt.Sprintf(`{"answer":%q,"questionId":%q}`, strings.Repeat("水", 500), maxID), maxID, strings.Repeat("水", 500)},
	} {
		repo := &memoryRepo{}
		g := &fakeGrader{method: "ai"}
		h := New(repo, g, &recorder{}, testOrigin, learner)
		w := serve(h, request("POST", "/api/check", tc.body))
		if w.Code != 200 || repo.id != tc.id || g.answer != tc.answer {
			t.Errorf("accepted boundary: status=%d id=%s answer=%q", w.Code, repo.id, g.answer)
		}
	}
}

func TestInvalidInputNeverReachesGrader(t *testing.T) {
	cases := []string{
		"", `{`, `[]`, `null`, `{}`, `{"questionId":"q"}`, `{"answer":"A"}`,
		`{"questionId":"q","answer":"\t \n"}`,
		`{"questionId":"q","answer":"a","attemptId":""}`,
		`{"questionId":"q","answer":"a","attemptId":null}`,
		`{"questionId":"q","answer":"a","attemptId":"bad-id"}`,
		`{"questionId":"q","answer":"a","answeredAt":"2026-12-28T00:00:00Z"}`,
		`{"questionId":"q","answer":"a","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620","answeredAt":"invalid"}`,
		`{"questionId":"q","answer":"a","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620"}`,
		`{"questionId":"q","answer":null}`, `{"questionId":"q","answer":[1]}`, `{"questionId":"q","answer":123}`,
		`{"questionId":"q","answer":"a","answer":"b"}`, `{"questionId":"q","answer":"a","\u0061nswer":"b"}`,
		`{"questionId":"q","answer":"a","extra":true}`, `{"questionid":"q","answer":"a"}`,
		`{"questionId":"a/b","answer":"a"}`, `{"questionId":"q","answer":"a\u0000"}`,
		`{"questionId":"q","answer":"\ud800"}`, `{"questionId":"q","answer":"a"`, sample + "{}", sample + "invalid",
		sample + strings.Repeat(" ", maxBodyBytes-len(sample)+1),
		strings.Replace(sample, "se-1-1", strings.Repeat("a", 65), 1),
		strings.Replace(sample, "Iron is hard.", strings.Repeat("水", 501), 1),
		strings.Replace(sample, "Iron is hard.", strings.Repeat(" ", 500)+"a", 1),
		strings.Replace(sample, "Iron is hard.", "\xff", 1),
	}
	for i, body := range cases {
		t.Run(fmt.Sprint(i), func(t *testing.T) {
			repo := &memoryRepo{}
			h := New(repo, nil, &recorder{}, testOrigin, learner)
			w := serve(h, request("POST", "/api/check", body))
			if repo.id != "" || w.Code != 400 || strings.TrimSpace(w.Body.String()) != `{"error":"invalid_input"}` {
				t.Errorf("unexpected response: %d %s", w.Code, w.Body.String())
			}
		})
	}
	for _, media := range []string{"", "text/plain", "application/json; charset=EUC-JP"} {
		r := request("POST", "/api/check", sample)
		r.Header.Set("Content-Type", media)
		if w := serve(New(nil, nil, &recorder{}, testOrigin, learner), r); w.Code != 400 {
			t.Errorf("%s: got %d", media, w.Code)
		}
	}
}

func TestOfflineAnswerStudyDate(t *testing.T) {
	now := time.Now()
	for _, tc := range []struct {
		name   string
		date   time.Time
		status int
		day    int
	}{
		{"yesterday", now.Add(-24 * time.Hour), 200, jstDay(now.Add(-24 * time.Hour))},
		{"small clock skew", now.Add(time.Minute), 200, jstDay(now)},
		{"clock too far ahead", now.Add(time.Hour), 400, 0},
		{"outside sync window", now.Add(-8 * 24 * time.Hour), 410, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &memoryRepo{}
			h := New(repo, &fakeGrader{method: "exact"}, &recorder{}, testOrigin, learner)
			body := fmt.Sprintf(`{"questionId":"q","answer":"A","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620","answeredAt":%q}`, tc.date.UTC().Format(time.RFC3339Nano))
			w := serve(h, request("POST", "/api/check", body))
			if w.Code != tc.status || repo.recordedDay != tc.day {
				t.Fatalf("got status=%d day=%d, want status=%d day=%d", w.Code, repo.recordedDay, tc.status, tc.day)
			}
		})
	}
}

func TestExpiredOfflineAnswerCanReplayAnExistingReceipt(t *testing.T) {
	repo := &memoryRepo{}
	h := New(repo, &fakeGrader{method: "exact"}, &recorder{}, testOrigin, learner)
	const body = `{"questionId":"q","answer":"A","attemptId":"99fa97c0-526a-492c-ab9f-beed7e377620"`
	if w := serve(h, request("POST", "/api/check", body+"}")); w.Code != 200 {
		t.Fatalf("initial grade returned %d", w.Code)
	}
	old := time.Now().Add(-8 * 24 * time.Hour).UTC().Format(time.RFC3339Nano)
	w := serve(h, request("POST", "/api/check", body+fmt.Sprintf(`,"answeredAt":%q}`, old)))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"replayed":true`) || repo.records != 1 {
		t.Fatalf("expected the prior receipt, got %d %s (records %d)", w.Code, w.Body, repo.records)
	}
}
