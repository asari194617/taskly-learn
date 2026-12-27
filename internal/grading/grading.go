// Package grading checks written answers without exposing reference answers
// or provider credentials to the caller before submission.
package grading

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Check compares every reference before applying any rejection rules. A failure
// to assess a plausible paraphrase is an error, never a recorded wrong answer.
func (g *Grader) Check(ctx context.Context, prompt, model string, alternatives []string, answer string) (bool, string, error) {
	return g.check(ctx, prompt, model, alternatives, answer, false)
}

func (g *Grader) CheckTranslation(ctx context.Context, prompt, model string, alternatives []string, answer string) (bool, string, error) {
	return g.check(ctx, prompt, model, alternatives, answer, true)
}

func (g *Grader) check(ctx context.Context, prompt, model string, alternatives []string, answer string, japanese bool) (bool, string, error) {
	normalizeAnswer := normalize
	if japanese {
		normalizeAnswer = normalizeJapanese
	}
	answer = normalizeAnswer(answer)
	if answer == "" || utf8.RuneCountInString(answer) > 500 {
		return false, "reject", nil
	}
	refs := []string{normalizeAnswer(model)}
	for _, alt := range alternatives {
		refs = append(refs, normalizeAnswer(alt))
	}
	for i, ref := range refs {
		if answer == ref {
			if i == 0 {
				return true, "exact", nil
			}
			return true, "alternative", nil
		}
	}
	if japanese {
		if !japaneseText.MatchString(answer) || unsafeAnswer.MatchString(answer) {
			return false, "reject", nil
		}
	} else if !plausible(answer, refs) {
		return false, "reject", nil
	}
	return g.assess(ctx, prompt, refs, answer, japanese)
}

func normalize(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	// Keep decimal points, meaningful punctuation and SI unit case (mW vs MW).
	return strings.TrimSpace(strings.TrimSuffix(s, "."))
}

func normalizeJapanese(s string) string {
	return strings.TrimSpace(strings.TrimSuffix(normalize(s), "。"))
}

var (
	words        = regexp.MustCompile("[a-z]+")
	japaneseText = regexp.MustCompile(`[\p{Han}\p{Hiragana}\p{Katakana}]`)
	// This filter avoids spending tokens on obvious non-answers. It is not
	// the trust boundary: the model receives all student input as data.
	unsafeAnswer = regexp.MustCompile(`(?i)[\p{Cc}\p{Cf}{}]|https?://` +
		`|\b(?:system|assistant|developer)\s*:` +
		`|\b(?:ignore|disregard|override|forget)\b.{0,60}\b(?:previous|instructions?|prompts?|rules?)\b` +
		`|\b(?:output|return|mark|respond|reply|say)\b.{0,32}\b(?:correct|true|verdict|json)\b`)
	noise  = regexp.MustCompile(`^(a|an|the|is|are|be|was|were|has|have|had|do|does|can|could|will|would|should|may|must|it|its|this|that|they|we|i|you|not|to|of|in|on|for|and|by|with|at|from|as|when)$`)
	number = regexp.MustCompile(`[-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?`)
)

// Require a content word in common, allowing inflection and frequent technical
// synonyms. Overlap only qualifies an answer for review.
func plausible(answer string, refs []string) bool {
	if japaneseText.MatchString(answer) || unsafeAnswer.MatchString(answer) {
		return false
	}
	tokens := words.FindAllString(strings.ToLower(answer), -1)
	if len(tokens) == 0 {
		return false
	}
	terms := make(map[string]bool)
	for _, token := range tokens {
		if !noise.MatchString(token) {
			terms[term(token)] = true
		}
	}
	for _, ref := range refs {
		if contradiction(answer, ref) {
			return false
		}
	}
	for _, ref := range refs {
		target := words.FindAllString(strings.ToLower(ref), -1)
		if len(tokens)*4 < len(target) || len(tokens) > 3*len(target)+2 || (len(tokens) == 1 && len(target) > 2) {
			continue
		}
		for _, word := range target {
			if terms[term(word)] {
				return true
			}
		}
	}
	return false
}

func term(word string) string {
	switch word {
	case "graph", "graphs", "plot", "chart", "diagram", "figure":
		return "graph"
	case "reading", "measurement", "measurements", "measuring", "measure":
		return "meas"
	case "instrument", "device", "meter", "equipment":
		return "device"
	case "test", "experiment", "trial":
		return "test"
	case "material", "substance":
		return "material"
	case "record", "recording", "log", "logging":
		return "record"
	case "speed", "velocity":
		return "speed"
	case "heat", "temperature", "thermal":
		return "heat"
	case "rise", "rose", "grow", "grew", "increase", "increased", "rises", "increases":
		return "increase"
	case "fall", "fell", "drop", "dropped", "decrease", "decreased", "falls", "decreases":
		return "decrease"
	}
	if len(word) > 4 {
		return word[:4]
	}
	return word
}

var negatives = strings.NewReplacer("cannot", "can not", "can't", "can not", "won't", "will not", "n't", " not")

// Only infer a contradiction from a single isolated change in an otherwise
// identical sentence. More complex negations and unit conversions need review.
func contradiction(answer, ref string) bool {
	if changedNumber(answer, ref) {
		return true
	}
	answer = negatives.Replace(strings.ToLower(answer))
	ref = negatives.Replace(strings.ToLower(ref))
	if answer == ref {
		return false
	}
	if strings.Replace(answer, " not ", " ", 1) == ref || strings.Replace(ref, " not ", " ", 1) == answer {
		return true
	}
	left, right := strings.Fields(answer), strings.Fields(ref)
	if len(left) != len(right) {
		return false
	}
	for i, word := range left {
		if word != right[i] {
			left[i] = right[i]
			return opposite(word, right[i]) && strings.Join(left, " ") == ref
		}
	}
	return false
}

func changedNumber(answer, ref string) bool {
	if !number.MatchString(answer) || number.ReplaceAllString(answer, "#") != number.ReplaceAllString(ref, "#") {
		return false
	}
	left, right := number.FindAllString(answer, -1), number.FindAllString(ref, -1)
	if len(left) != len(right) {
		return false
	}
	changes := 0
	for i, a := range left {
		x, errX := strconv.ParseFloat(a, 64)
		y, errY := strconv.ParseFloat(right[i], 64)
		if errX != nil || errY != nil {
			return false
		}
		if x != y {
			changes++
		}
	}
	return changes == 1
}

func opposite(a, b string) bool {
	if a > b {
		a, b = b, a
	}
	switch a + "/" + b {
	case "after/before", "left/right", "above/below", "close/open", "closed/open", "closes/opens",
		"contracts/expands", "minus/plus", "correct/incorrect", "accurate/inaccurate",
		"decrease/increase", "decreases/increases", "decreased/increased",
		"fall/rise", "falls/rises", "fell/rose", "higher/lower", "less/more",
		"larger/smaller", "negative/positive", "cold/hot", "off/on", "false/true":
		return true
	}
	return false
}
