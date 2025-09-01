import { ExtractionResult } from '../types';

const SYSTEM_PROMPT = `You extract calendar events from webpage text.
Return ONLY a valid JSON array of EventItem objects (no prose, no markdown, no explanations).
The response must be a valid JSON array starting with [ and ending with ].
Assume default timezone: Europe/Amsterdam unless the text states a different timezone.
Infer year if missing from context (page title, URL, today).
Prefer ISO 8601 with timezone offsets.
Map words like "deadline", "due", "submission" to all-day (end at 23:59) unless a time is given.
If only a start time is provided, set end = start + 1 hour by default.
Include: confidence (0–1) and rawSnippets (the exact lines you used).
Do not include any fields other than the EventItem schema.
IMPORTANT: Return ONLY the JSON array, nothing else.`;

export async function callLLM(payload: ExtractionResult): Promise<string> {
  const { apiKey, model, apiProvider } = await chrome.storage.sync.get({ 
    apiKey: "", 
    model: "meta-llama/llama-3.3-70b-instruct:free",
    apiProvider: "openrouter"
  });
  
  if (!apiKey) {
    throw new Error("Missing AI API key. Please set it in the options page.");
  }

  const nowISO = new Date().toISOString();
  const defaultTimezone = "Europe/Amsterdam";
  
  const userPayload = {
    url: payload.url,
    pageTitle: payload.pageTitle,
    nowISO,
    defaultTimezone,
    snippets: payload.textSnippets,
    timeTags: payload.timeTags
  };

  let apiUrl: string;
  let headers: Record<string, string>;
  let body: any;

  if (apiProvider === "openrouter") {
    // OpenRouter API
    apiUrl = "https://openrouter.ai/api/v1/chat/completions";
    headers = { 
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://event-scraper-extension.com",
      "X-Title": "Event Scraper Extension"
    };
    body = {
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(userPayload) }
      ]
      // Note: response_format is only supported by OpenAI models
    };
  } else {
    // OpenAI API (fallback)
    apiUrl = "https://api.openai.com/v1/chat/completions";
    headers = { 
      "Authorization": `Bearer ${apiKey}`, 
      "Content-Type": "application/json" 
    };
    body = {
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(userPayload) }
      ],
      response_format: { type: "json_object" }
    };
  }

  try {
    const res = await fetch(apiUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`API request failed: ${res.status} ${res.statusText} - ${errorText}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (!content) {
      throw new Error("No response content from API");
    }

    // Try to extract JSON from the response
    try {
      const parsed = JSON.parse(content);
      // If it's an object with events array, extract it
      if (parsed.events && Array.isArray(parsed.events)) {
        return JSON.stringify(parsed.events);
      }
      // If it's directly an array, return as is
      if (Array.isArray(parsed)) {
        return content;
      }
      // If it's an object, try to find any array property
      for (const key in parsed) {
        if (Array.isArray(parsed[key])) {
          return JSON.stringify(parsed[key]);
        }
      }
      return "[]";
    } catch {
      // If parsing fails, try to extract JSON array from the text
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      return jsonMatch ? jsonMatch[0] : "[]";
    }
  } catch (error) {
    console.error("LLM API error:", error);
    throw new Error(`Failed to call AI API: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}
