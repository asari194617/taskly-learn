package grading

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"io"
	"time"
)

// GradeCache stores definitive AI verdicts for normalized grading inputs.
type GradeCache interface {
	CachedGrade(ctx context.Context, key [32]byte) (correct, found bool, err error)
	SaveGrade(ctx context.Context, key [32]byte, correct bool) error
}

type gradeCache struct {
	store GradeCache
	key   []byte
}

// NewCached uses the server secret to derive a separate key for answer fingerprints.
func NewCached(sakuraKey, openAIKey string, store GradeCache, serverSecret []byte) *Grader {
	g := New(sakuraKey, openAIKey)
	mac := hmac.New(sha256.New, serverSecret)
	io.WriteString(mac, "taskly-learn/grading-cache/v1")
	g.cache = &gradeCache{store: store, key: mac.Sum(nil)}
	return g
}

func (c *gradeCache) fingerprint(input []byte) [32]byte {
	mac := hmac.New(sha256.New, c.key)
	// A change to the grading instructions, configured models, or input
	// (prompt, references, answer, language) invalidates prior verdicts.
	io.WriteString(mac, instructions+"\x00"+sakuraModel+"\x00"+openAIModel+"\x00")
	mac.Write(input)
	var key [32]byte
	mac.Sum(key[:0])
	return key
}

// Keep optional cache I/O outside the provider deadline and fall back promptly.
const gradeCacheTimeout = 250 * time.Millisecond

func (c *gradeCache) lookup(ctx context.Context, key [32]byte) (correct, found bool) {
	ctx, cancel := context.WithTimeout(ctx, gradeCacheTimeout)
	defer cancel()
	correct, found, err := c.store.CachedGrade(ctx, key)
	return correct, found && err == nil
}

func (c *gradeCache) save(ctx context.Context, key [32]byte, correct bool) {
	ctx, cancel := context.WithTimeout(ctx, gradeCacheTimeout)
	defer cancel()
	_ = c.store.SaveGrade(ctx, key, correct)
}
