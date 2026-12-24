import OpenAI from "openai";
import { AppError } from "../utils/AppError.js";

// The only place that talks to an LLM. Works with any OpenAI-compatible API (hosted open-weights
// models included) and is configured entirely through environment variables:
//   AI_API_KEY, AI_BASE_URL, AI_MODEL     (OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL still work)
//   AI_ENABLED=false                      switch AI off (the rest of the app keeps working)
//   AI_TIMEOUT_MS (default 20000), AI_MAX_RETRIES (default 0)
//   AI_JSON_MODE=false                    for providers without response_format support
// The key is read on the server only and is never sent to the frontend.

const int = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) >= 0 && v !== undefined && v !== "" ? Number(v) : fallback);

export const getConfig = (env = process.env) => ({
  apiKey: env.AI_API_KEY || env.OPENAI_API_KEY,
  baseURL: env.AI_BASE_URL || env.OPENAI_BASE_URL || undefined,
  model: env.AI_MODEL || env.OPENAI_MODEL,
  timeoutMs: int(env.AI_TIMEOUT_MS, 20000) || 20000,
  maxRetries: int(env.AI_MAX_RETRIES, 0),
  jsonMode: env.AI_JSON_MODE !== "false",
  enabled: env.AI_ENABLED !== "false",
});

export const isAiAvailable = (env = process.env) => {
  const c = getConfig(env);
  return c.enabled && Boolean(c.apiKey) && Boolean(c.model);
};

let cached; // { key, client }
let injected; // tests can inject a fake client
export const setClientForTests = (client) => {
  injected = client;
};

const getClient = (c) => {
  if (injected) return injected;
  const key = JSON.stringify([c.apiKey, c.baseURL, c.timeoutMs, c.maxRetries]);
  if (cached?.key !== key) {
    cached = {
      key,
      client: new OpenAI({
        apiKey: c.apiKey,
        baseURL: c.baseURL,
        timeout: c.timeoutMs,
        maxRetries: c.maxRetries,
      }),
    };
  }
  return cached.client;
};

// Open-weights "reasoning" models sometimes return <think>...</think> before the answer.
const clean = (text) => text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

// Returns the model's text. Every failure becomes an AppError with a stable code:
//   AI_DISABLED 503 | AI_RATE_LIMITED 429 | AI_TIMEOUT 504 | AI_UNAVAILABLE 502 | AI_BAD_RESPONSE 502
export const complete = async ({ system, user, json = false }) => {
  const c = getConfig();
  if (!isAiAvailable()) {
    throw new AppError(503, "AI_DISABLED", "AI suggestions are not available right now.");
  }

  let response;
  try {
    response = await getClient(c).chat.completions.create({
      model: c.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      ...(json && c.jsonMode ? { response_format: { type: "json_object" } } : {}),
    });
  } catch (error) {
    console.error("AI provider error:", error.status, error.name, error.message);
    if (error.status === 429) {
      throw new AppError(429, "AI_RATE_LIMITED", "The AI service is busy. Please try again shortly.");
    }
    if (error.name === "APIConnectionTimeoutError") {
      throw new AppError(504, "AI_TIMEOUT", "The AI service took too long to respond.");
    }
    throw new AppError(502, "AI_UNAVAILABLE", "AI suggestions are currently unavailable.");
  }

  const text = clean(response?.choices?.[0]?.message?.content ?? "");
  if (!text) {
    throw new AppError(502, "AI_BAD_RESPONSE", "The AI service returned an empty response.");
  }
  return text;
};

// Parses a JSON object from model output, tolerating code fences or surrounding prose.
export const parseJsonObject = (text) => {
  const stripped = text.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  for (const candidate of [stripped, stripped.slice(stripped.indexOf("{"), stripped.lastIndexOf("}") + 1)]) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch {
      /* try the next candidate */
    }
  }
  throw new AppError(502, "AI_BAD_RESPONSE", "The AI service returned data in an unexpected format.");
};
