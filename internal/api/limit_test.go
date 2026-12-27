package api

import (
	"net/netip"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestOriginVerification(t *testing.T) {
	t.Setenv("LEARN_REVISION", "ab012")
	h := New(&memoryRepo{}, nil, &recorder{}, "token")
	w := serve(h, request("GET", "/healthz", ""))
	if w.Code != 200 || w.Header().Get("X-Learn-Revision") != "ab012" {
		t.Fatal(w.Code, w.Header())
	}
	for _, tc := range []struct {
		token, ip string
		status    int
	}{
		{"", "", 403}, {"fake", "192.0.2.1", 403}, {"token", "", 403}, {"token", "bad", 403},
		{"token", "2001:db8::1%zone", 403}, {"token", "192.0.2.1", 200}, {"token", "2001:db8::1", 200},
	} {
		r := request("GET", "/api/catalog", "")
		r.Header.Set("X-Learn-Token", tc.token)
		r.Header.Set("CF-Connecting-IP", tc.ip)
		w := serve(h, r)
		if w.Code != tc.status || w.Header().Get("X-Learn-Revision") != "" {
			t.Error(tc, w.Code)
		}
	}
	for _, key := range []string{"X-Learn-Token", "CF-Connecting-IP"} {
		r := request("POST", "/api/check", sample)
		r.Header.Set("X-Learn-Token", "token")
		r.Header.Set("CF-Connecting-IP", "192.0.2.1")
		r.Header.Add(key, "duplicate")
		if w := serve(h, r); w.Code != 403 {
			t.Error(key, w.Code)
		}
	}
}

func TestAddressLimit(t *testing.T) {
	for _, token := range []string{"token", ""} {
		h := New(&memoryRepo{}, nil, &recorder{}, token)
		for i := 0; i < maxPerMinute; i++ {
			r := request("GET", "/api/catalog", "")
			r.Header.Set("X-Learn-Token", token)
			r.Header.Set("CF-Connecting-IP", "2001:db8::1")
			if w := serve(h, r); w.Code != 200 {
				t.Fatal(i, w.Code)
			}
		}
		r := request("POST", "/api/check", sample)
		r.Header.Set("X-Learn-Token", token)
		r.Header.Set("CF-Connecting-IP", "2001:db8::2")
		if token == "" {
			r.Header.Set("CF-Connecting-IP", "192.0.2.11")
		}
		if w := serve(h, r); w.Code != 429 || w.Header().Get("Retry-After") != "60" {
			t.Fatal(w.Code, w.Header())
		}
		r = request("GET", "/api/catalog", "")
		r.Header.Set("X-Learn-Token", token)
		r.Header.Set("CF-Connecting-IP", "2001:db8:1::1")
		r.RemoteAddr = "192.0.2.22:12345"
		if w := serve(h, r); w.Code != 200 {
			t.Fatal(w.Code)
		}
	}
}

func TestBoundedConcurrentLimiter(t *testing.T) {
	var l limiter
	now := time.Now()
	addr := netip.MustParseAddr("192.0.2.10")
	var allowed atomic.Int64
	var wg sync.WaitGroup
	for range 2 * maxPerMinute {
		wg.Go(func() {
			if l.allow(addr, now) {
				allowed.Add(1)
			}
		})
	}
	wg.Wait()
	if allowed.Load() != maxPerMinute {
		t.Fatal(allowed.Load())
	}
	for i := 1; i < maxClients; i++ {
		addr = addr.Next()
		if !l.allow(addr, now) {
			t.Fatal(i)
		}
	}
	if l.allow(addr.Next(), now.Add(time.Minute-time.Nanosecond)) {
		t.Fatal("tracked more clients than the limit")
	}
	if !l.allow(addr, now) {
		t.Fatal("blocked existing address")
	}
	if !l.allow(addr.Next(), now.Add(time.Minute)) {
		t.Fatal("limit did not reset")
	}
}
