package grading

import "encoding/json"

const openAIModel = "gpt-6-luna"

func openAIPayload(input string) map[string]any {
	return map[string]any{
		"model": openAIModel, "service_tier": "fast", "store": false, "max_output_tokens": 80,
		"reasoning":    map[string]string{"effort": "none"},
		"instructions": instructions, "input": input,
		"text": map[string]any{"format": map[string]any{
			"type": "json_schema", "name": "grade", "strict": true,
			"schema": verdictSchema(),
		}},
	}
}

func openAIOutput(body []byte) string {
	var response struct {
		Status string
		Output []struct {
			Type, Role string
			Content    []struct{ Type, Text string }
		}
	}
	if json.Unmarshal(body, &response) != nil || response.Status != "completed" {
		return ""
	}
	var text string
	for _, item := range response.Output {
		if item.Type == "reasoning" {
			continue
		}
		if text != "" || item.Type != "message" || item.Role != "assistant" || len(item.Content) != 1 {
			return ""
		}
		part := item.Content[0]
		if part.Type != "output_text" || part.Text == "" {
			return ""
		}
		text = part.Text
	}
	return text
}
