package grading

import "encoding/json"

func geminiPayload(input string) map[string]any {
	// Stateless generateContent, with no conversation, tools or explicit cache.
	// The store flag belongs to the separate Interactions API.
	return map[string]any{
		"systemInstruction": map[string]any{"parts": []map[string]string{{"text": instructions}}},
		"contents": []map[string]any{
			{"role": "user", "parts": []map[string]string{{"text": input}}},
		},
		"generationConfig": map[string]any{
			"candidateCount": 1, "maxOutputTokens": 80,
			"responseMimeType": "application/json", "responseJsonSchema": verdictSchema(),
		},
	}
}

func geminiOutput(body []byte) string {
	var response struct {
		PromptFeedback struct{ BlockReason string }
		Candidates     []struct {
			FinishReason string
			Content      struct {
				Role  string
				Parts []struct {
					Text    string
					Thought bool
				}
			}
		}
	}
	if json.Unmarshal(body, &response) != nil || response.PromptFeedback.BlockReason != "" || len(response.Candidates) != 1 {
		return ""
	}
	candidate := response.Candidates[0]
	content := candidate.Content
	if candidate.FinishReason != "STOP" || content.Role != "model" || len(content.Parts) != 1 || content.Parts[0].Thought {
		return ""
	}
	return content.Parts[0].Text
}
