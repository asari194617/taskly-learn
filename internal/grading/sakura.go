package grading

import "encoding/json"

const sakuraModel = "gpt-oss-120b"

func sakuraPayload(input string) map[string]any {
	return map[string]any{
		"model": sakuraModel, "max_tokens": 256, "reasoning_effort": "low", "temperature": 0,
		"messages": []map[string]string{
			{"role": "system", "content": instructions},
			{"role": "user", "content": input},
		},
		"response_format": map[string]any{
			"type": "json_schema", "json_schema": map[string]any{
				"name": "grade", "strict": true, "schema": verdictSchema(),
			},
		},
	}
}

func sakuraOutput(body []byte) string {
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
