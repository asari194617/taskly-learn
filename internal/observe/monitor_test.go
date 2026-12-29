package observe

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func cleanEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{"SENTRY_DSN", "DISCORD_WEBHOOK_URL", "DD_DOGSTATSD_URL", "APP_ENV", "LEARN_REVISION"} {
		t.Setenv(key, "")
	}
}

func newMonitor(t *testing.T) *Monitor {
	t.Helper()
	m, err := New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(m.Close)
	return m
}

func TestDisabled(t *testing.T) {
	cleanEnv(t)
	t.Setenv("DISCORD_WEBHOOK_URL", "must be ignored")
	t.Setenv("APP_ENV", "unknown\nvalue")
	m := newMonitor(t)
	if m.env != "development" || m.webhook != "" || m.client != nil || m.datagrams != nil {
		t.Fatal("unexpected destination or unsafe environment")
	}
	m.Error(nil)
	m.Error(errors.New("lookup_failed"))
	m.Record("grading.reject", 0)
}

func TestInvalidConfiguration(t *testing.T) {
	for key, value := range map[string]string{
		"SENTRY_DSN":          "bogus-secret",
		"DISCORD_WEBHOOK_URL": "https://discord.com@bad.invalid/api/webhooks/1/secret",
		"DD_DOGSTATSD_URL":    "unix://relative/secret",
	} {
		t.Run(key, func(t *testing.T) {
			cleanEnv(t)
			t.Setenv("APP_ENV", "production")
			t.Setenv(key, value)
			if _, err := New(); err == nil || strings.Contains(err.Error(), "secret") || !strings.Contains(err.Error(), key) {
				t.Fatal("expected sanitized configuration error")
			}
		})
	}
}

func TestDogStatsD(t *testing.T) {
	cleanEnv(t)
	// macOS has a short maximum Unix socket path.
	dir, err := os.MkdirTemp("/tmp", "learn-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	addr := &net.UnixAddr{Name: dir + "/dsd", Net: "unixgram"}
	sock, err := net.ListenUnixgram("unixgram", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer sock.Close()
	t.Setenv("DD_DOGSTATSD_URL", "unix://"+addr.Name)
	t.Setenv("APP_ENV", "qa")
	m := newMonitor(t)
	m.Record("grading.ai\nprivate:1|c", 0)
	m.Record("grading.ai", -1)
	m.Record("grading.ai", 1234*time.Microsecond)
	m.Record("http.check.ok", 0)
	m.Close()
	m.Record("http.check.error", time.Second)
	sock.SetReadDeadline(time.Now().Add(time.Second))
	for _, tc := range []struct{ event, ms string }{{"grading.ai", "1.234"}, {"http.check.ok", "0.000"}} {
		buf := make([]byte, 1024)
		n, err := sock.Read(buf)
		if err != nil {
			t.Fatal(err)
		}
		tags := "|#service:taskly-learn,env:qa,event:" + tc.event
		if got := string(buf[:n]); got != "taskly.learn.events:1|c"+tags+"\ntaskly.learn.duration_ms:"+tc.ms+"|d"+tags {
			t.Error("unexpected datagram")
		}
	}
}

func TestHTTPMetricsAllowOnlyFixedRoutes(t *testing.T) {
	m := &Monitor{env: "qa", datagrams: make(chan string, 1)}
	defer m.Close()
	for _, route := range []string{"start", "callback", "logout", "session", "ready", "health", "admin", "catalog", "overview", "check"} {
		for _, outcome := range []string{"ok", "error"} {
			event := "http." + route + "." + outcome
			m.Record(event, time.Millisecond)
			tags := "|#service:taskly-learn,env:qa,event:" + event
			select {
			case payload := <-m.datagrams:
				if payload != "taskly.learn.events:1|c"+tags+"\ntaskly.learn.duration_ms:1.000|d"+tags {
					t.Errorf("incorrect count or duration for %s", event)
				}
			default:
				t.Errorf("missing metrics for %s", event)
			}
		}
	}
	for _, event := range []string{"http.callback.ok?code=private", "http.session.ok,account:private", "http.private.error", "http.logout.error\nprivate:1|c"} {
		m.Record(event, 0)
	}
	if len(m.datagrams) != 0 {
		t.Fatal("unsafe authentication event accepted")
	}
}

func TestUnavailableAgentAndConcurrentClose(t *testing.T) {
	cleanEnv(t)
	t.Setenv("DD_DOGSTATSD_URL", "unix:///missing/dsd")
	m := newMonitor(t)
	m.Record("http.health.error", 0)
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			for range 100 {
				m.Record("http.health.ok", time.Second)
				m.Error(errors.New("health_failed"))
			}
		})
	}
	m.Close()
	wg.Wait()
}

func TestDiscordQueueCooldownAndPrivacy(t *testing.T) {
	cleanEnv(t)
	t.Setenv("APP_ENV", "production")
	t.Setenv("DISCORD_WEBHOOK_URL", "https://discord.com/api/webhooks/1/example")
	m := newMonitor(t)
	requests := make(chan string, 8)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("wrong request")
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		requests <- string(body)
		<-release
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	m.webhook = server.URL
	m.Error(errors.New("catalog_failed"))
	m.Error(errors.New("catalog_failed"))
	m.Error(errors.New("identity_failed: private answer @everyone"))
	for _, code := range []string{"identity_failed", "progress_failed", "record_failed"} {
		m.Error(errors.New(code))
		m.Error(errors.New(code))
	}
	m.last["catalog_failed"] = time.Now().Add(-alertInterval)
	m.Error(errors.New("catalog_failed"))
	close(release)
	m.Close()
	m.Error(errors.New("grading_unavailable"))
	if len(requests) != 6 {
		t.Fatalf("expected 6 alerts, got %d", len(requests))
	}
	close(requests)
	remaining := map[string]int{"internal_error": 1, "catalog_failed": 2, "identity_failed": 1, "progress_failed": 1, "record_failed": 1}
	for body := range requests {
		if strings.Contains(body, "private") || strings.Contains(body, "@everyone") {
			t.Error("leaked input")
		}
		for code := range remaining {
			if strings.Contains(body, code) {
				remaining[code]--
			}
		}
		var message struct {
			Mentions struct{ Parse []string } `json:"allowed_mentions"`
			Embeds   []struct {
				Title, Description, Timestamp string
				Color                         int
			}
		}
		if err := json.Unmarshal([]byte(body), &message); err != nil {
			t.Fatal(err)
		}
		if len(message.Embeds) != 1 || message.Mentions.Parse == nil || len(message.Mentions.Parse) != 0 {
			t.Fatal("bad payload")
		}
		e := message.Embeds[0]
		if e.Title == "" || e.Color == 0 || e.Timestamp == "" || e.Description == "" {
			t.Fatal("missing embed fields")
		}
	}
	for code, n := range remaining {
		if n != 0 {
			t.Errorf("wrong number of alerts for %s", code)
		}
	}
}

func TestDiscordNoRedirectOrRetry(t *testing.T) {
	cleanEnv(t)
	t.Setenv("APP_ENV", "production")
	var count atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		http.Redirect(w, r, "/redirect", http.StatusTemporaryRedirect)
	}))
	m := newMonitor(t)
	m.webhook = server.URL
	m.Error(errors.New("lookup_failed"))
	m.Close()
	server.Close()
	if count.Load() != 1 {
		t.Error("redirect followed")
	}
	m.alert("internal_error", time.Now()) // connection refused
}

func TestSentryPrivacy(t *testing.T) {
	cleanEnv(t)
	envelopes := make(chan string, 4)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/1/envelope/" {
			t.Error("unexpected Sentry endpoint")
		}
		payload, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		envelopes <- string(payload)
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	revision := strings.Repeat("a", 40)
	t.Setenv("LEARN_REVISION", revision)
	t.Setenv("SENTRY_DSN", strings.Replace(server.URL, "//", "//example@", 1)+"/1")
	t.Setenv("APP_ENV", "qa")
	m := newMonitor(t)
	m.datagrams = make(chan string, 4)
	m.Error(errors.New("identity_failed: private key or answer"))
	m.Error(errors.New("identity_failed"))
	m.Error(errors.New("progress_failed"))
	m.Error(errors.New("record_failed"))
	m.Close()
	remaining := map[string]bool{"internal_error": true, "identity_failed": true, "progress_failed": true, "record_failed": true}
	for _, code := range []string{"internal_error", "identity_failed", "progress_failed", "record_failed"} {
		if got := <-m.datagrams; got != "taskly.learn.failures:1|c|#service:taskly-learn,env:qa,event:"+code {
			t.Errorf("unexpected failure metric for %s", code)
		}
		select {
		case got := <-envelopes:
			if strings.Contains(got, "private") || !strings.Contains(got, revision) || !strings.Contains(got, "taskly-learn") || !strings.Contains(got, `"environment":"qa"`) {
				t.Error("unexpected envelope")
			}
			for candidate := range remaining {
				if strings.Contains(got, `"message":"`+candidate+`"`) && strings.Contains(got, `"fingerprint":["taskly-learn","`+candidate+`"]`) {
					delete(remaining, candidate)
				}
			}
		default:
			t.Fatal("no Sentry event")
		}
	}
	if len(remaining) > 0 {
		t.Error("missing error class or fingerprint")
	}
}
