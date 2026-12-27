package grading

import "encoding/json"

func chatMessages(input string) []map[string]string {
	return []map[string]string{
		{"role": "system", "content": instructions},
		{"role": "user", "content": input},
	}
}

func ayaPayload(input string) map[string]any {
	// Tiny Aya's model card documents Chat but does not promise schema
	// constraints. Ask for JSON and validate the entire result in verdict.
	return map[string]any{
		"model": "tiny-aya-global", "messages": chatMessages(input),
		"max_tokens": 80, "temperature": 0,
	}
}

func ayaOutput(body []byte) string {
	var response struct {
		Finish  string `json:"finish_reason"`
		Message struct {
			Role    string
			Content []struct{ Type, Text string }
		}
	}
	if json.Unmarshal(body, &response) != nil || response.Finish != "COMPLETE" ||
		response.Message.Role != "assistant" || len(response.Message.Content) != 1 || response.Message.Content[0].Type != "text" {
		return ""
	}
	return response.Message.Content[0].Text
}

func qwenPayload(input string) map[string]any {
	return map[string]any{
		"model": "Qwen/Qwen3-30B-A3B", "messages": chatMessages(input),
		"max_tokens": 80, "reasoning_effort": "none",
		"chat_template_kwargs": map[string]bool{"enable_thinking": false},
		"response_format": map[string]any{
			"type": "json_schema", "json_schema": map[string]any{
				"name": "grade", "strict": true, "schema": verdictSchema(),
			},
		},
	}
}

func qwenOutput(body []byte) string {
	var response struct {
		Choices []struct {
			Finish  string `json:"finish_reason"`
			Message struct{ Role, Content, Refusal string }
		}
	}
	if json.Unmarshal(body, &response) != nil || len(response.Choices) != 1 {
		return ""
	}
	choice := response.Choices[0]
	if choice.Finish != "stop" || choice.Message.Role != "assistant" || choice.Message.Refusal != "" {
		return ""
	}
	return choice.Message.Content
}
