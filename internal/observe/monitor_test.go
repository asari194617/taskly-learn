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
			t.Errorf("unexpected datagram %q", got)
		}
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
	m.Error(errors.New("private answer @everyone"))
	m.last["catalog_failed"] = time.Now().Add(-alertInterval)
	m.Error(errors.New("catalog_failed"))
	close(release)
	m.Close()
	m.Error(errors.New("grading_unavailable"))
	if len(requests) != 3 {
		t.Fatalf("expected 3 alerts, got %d", len(requests))
	}
	close(requests)
	var internal int
	for body := range requests {
		if strings.Contains(body, "private") || strings.Contains(body, "@everyone") {
			t.Error("leaked input")
		}
		if strings.Contains(body, "internal_error") {
			internal++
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
	if internal != 1 {
		t.Fatal("unknown errors must have a fixed classification")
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
	m.Error(errors.New("private key or answer"))
	m.Close()
	select {
	case got := <-envelopes:
		if strings.Contains(got, "private") || !strings.Contains(got, "internal_error") || !strings.Contains(got, revision) || !strings.Contains(got, "taskly-learn") || !strings.Contains(got, `"environment":"qa"`) {
			t.Errorf("unexpected envelope %q", got)
		}
	default:
		t.Fatal("no Sentry event")
	}
}
