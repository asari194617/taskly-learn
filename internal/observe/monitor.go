// Package observe accepts only fixed application event names. Avoid attaching
// requests, raw errors or submissions to any telemetry.
package observe

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/getsentry/sentry-go"
)

const (
	service       = "taskly-learn"
	alertInterval = 5 * time.Minute
	timeout       = 2 * time.Second
)

var webhookURL = regexp.MustCompile(`^https://discord\.com/api/webhooks/[0-9]+/[A-Za-z0-9._-]+$`)

type Monitor struct {
	env       string
	client    *sentry.Client
	datagrams chan string
	webhook   string
	http      *http.Client

	mu      sync.Mutex
	closed  bool
	last    map[string]time.Time
	pending sync.WaitGroup
}

func New() (*Monitor, error) {
	env := os.Getenv("APP_ENV")
	switch env {
	case "production", "qa", "staging":
	default:
		env = "development"
	}
	m := &Monitor{
		env:  env,
		last: make(map[string]time.Time),
		http: &http.Client{Timeout: timeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
	if env == "production" {
		m.webhook = os.Getenv("DISCORD_WEBHOOK_URL")
		if m.webhook != "" && !webhookURL.MatchString(m.webhook) {
			return nil, errors.New("invalid DISCORD_WEBHOOK_URL")
		}
	}
	agent := os.Getenv("DD_DOGSTATSD_URL")
	if agent != "" && !strings.HasPrefix(agent, "unix:///") {
		return nil, errors.New("DD_DOGSTATSD_URL must use an absolute unix socket path")
	}
	if dsn := os.Getenv("SENTRY_DSN"); dsn != "" {
		release := os.Getenv("LEARN_REVISION")
		if valid, _ := regexp.MatchString(`^[a-f0-9]{40}$`, release); !valid {
			release = ""
		}
		client, err := sentry.NewClient(sentry.ClientOptions{
			Release: release,
			Dsn:     dsn, Environment: env, ServerName: service, Tags: map[string]string{"service": service},
			HTTPClient:   m.http,
			Integrations: func([]sentry.Integration) []sentry.Integration { return nil },
		})
		if err != nil {
			return nil, errors.New("invalid SENTRY_DSN")
		}
		m.client = client
	}
	if agent != "" {
		m.datagrams = make(chan string, 64)
		m.pending.Go(func() { m.sendMetrics(strings.TrimPrefix(agent, "unix://")) })
	}
	return m, nil
}

// Record queues one sample with a bounded label set. Dropping samples when the
// agent falls behind keeps its availability independent of learner requests.
func (m *Monitor) Record(event string, duration time.Duration) {
	if m.datagrams == nil || duration < 0 {
		return
	}
	switch event {
	case "http.admin.ok", "http.admin.error", "http.catalog.ok", "http.catalog.error", "http.check.ok", "http.check.error",
		"http.overview.ok", "http.overview.error",
		"http.health.ok", "http.health.error", "http.ready.ok", "http.ready.error",
		"http.start.ok", "http.start.error", "http.callback.ok", "http.callback.error",
		"http.logout.ok", "http.logout.error", "http.session.ok", "http.session.error", "http.rate_limited",
		"grading.exact", "grading.alternative", "grading.reject", "grading.ai", "grading.unavailable", "grading.rate_limited":
	default:
		return
	}
	tags := m.tags(event)
	packet := fmt.Sprintf("taskly.learn.events:1|c%s\ntaskly.learn.duration_ms:%.3f|d%s", tags, duration.Seconds()*1000, tags)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	m.enqueue(packet)
}

func (m *Monitor) tags(event string) string {
	return "|#service:" + service + ",env:" + m.env + ",event:" + event
}

// Call with m.mu held and the monitor open. A disabled agent has a nil queue.
func (m *Monitor) enqueue(packet string) {
	select {
	case m.datagrams <- packet:
	default:
	}
}

// Resolve the path on each send so an agent restart does not leave us
// connected to a removed socket.
func (m *Monitor) sendMetrics(path string) {
	addr := &net.UnixAddr{Name: path, Net: "unixgram"}
	var nextWarning time.Time
	for packet := range m.datagrams {
		conn, err := net.DialUnix("unixgram", nil, addr)
		if err == nil {
			conn.SetWriteDeadline(time.Now().Add(5 * time.Millisecond))
			_, err = conn.Write([]byte(packet))
			conn.Close()
		}
		if err != nil && time.Now().After(nextWarning) {
			slog.Warn("DogStatsD delivery failed")
			nextWarning = time.Now().Add(time.Minute)
		}
	}
}

func (m *Monitor) Error(err error) {
	if err == nil {
		return
	}
	code := err.Error()
	switch code {
	case "catalog_failed", "lookup_failed", "health_failed", "grading_unavailable",
		"identity_failed", "progress_failed", "record_failed":
	default:
		code = "internal_error"
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	if m.datagrams != nil {
		m.enqueue("taskly.learn.failures:1|c" + m.tags(code))
	}
	if m.client != nil {
		event := sentry.NewEvent()
		event.Level = sentry.LevelError
		event.Message = code
		event.Fingerprint = []string{service, code}
		m.client.CaptureEvent(event, nil, nil)
	}
	if m.webhook == "" || time.Since(m.last[code]) < alertInterval {
		return
	}
	now := time.Now()
	m.last[code] = now
	m.pending.Go(func() { m.alert(code, now) })
}

func (m *Monitor) alert(code string, at time.Time) {
	payload, _ := json.Marshal(map[string]any{
		"allowed_mentions": map[string]any{"parse": []string{}},
		"embeds": []map[string]any{{
			"title":       "Taskly Learn 本番 API で障害が発生しました",
			"description": "`" + code + "`\nSentry と Datadog の taskly-learn を確認してください。",
			"color":       0xe55252, "timestamp": at.UTC().Format(time.RFC3339),
		}},
	})
	resp, err := m.http.Post(m.webhook, "application/json", bytes.NewReader(payload))
	if err != nil {
		// HTTP errors can include the entire webhook URL.
		slog.Warn("Discord alert delivery failed")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		slog.Warn("Discord alert rejected", "status", resp.StatusCode)
	}
}

// Close drains accepted alerts and metrics. It may race with Record or Error.
func (m *Monitor) Close() {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return
	}
	m.closed = true
	if m.datagrams != nil {
		close(m.datagrams)
	}
	m.mu.Unlock()
	m.pending.Wait()
	if m.client != nil {
		m.client.Flush(timeout)
		m.client.Close()
	}
}
