package api

import (
	"crypto/subtle"
	"net/http"
	"net/netip"
	"sync"
	"time"
)

func clientAddress(r *http.Request, token string) (netip.Addr, bool) {
	var addr netip.Addr
	if token != "" {
		if len(r.Header.Values("X-Learn-Token")) != 1 || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Learn-Token")), []byte(token)) != 1 || len(r.Header.Values("CF-Connecting-IP")) != 1 {
			return netip.Addr{}, false
		}
		addr, _ = netip.ParseAddr(r.Header.Get("CF-Connecting-IP"))
	} else {
		peer, _ := netip.ParseAddrPort(r.RemoteAddr)
		addr = peer.Addr()
	}
	if !addr.IsValid() || addr.Zone() != "" {
		return netip.Addr{}, false
	}
	addr = addr.Unmap()
	if addr.Is6() {
		addr = netip.PrefixFrom(addr, 64).Masked().Addr()
	}
	return addr, true
}

const (
	maxPerMinute = 60
	maxClients   = 8192
)

// The map is discarded each minute. Bound it even under address churn and
// fail closed rather than evict a client that has exhausted its allowance.
type limiter struct {
	mu     sync.Mutex
	reset  time.Time
	counts map[netip.Addr]int
}

func (l *limiter) allow(addr netip.Addr, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !now.Before(l.reset) {
		l.counts = make(map[netip.Addr]int)
		l.reset = now.Add(time.Minute)
	}
	n := l.counts[addr]
	if n >= maxPerMinute || (n == 0 && len(l.counts) >= maxClients) {
		return false
	}
	l.counts[addr] = n + 1
	return true
}
