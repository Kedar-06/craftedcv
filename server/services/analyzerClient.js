import { AppError } from "../utils/AppError.js";

// Client for the Python NLP analyzer (analyzer/). Server-to-server only: the browser never sees the
// analyzer URL or key. Configure with:
//   ANALYZER_URL, ANALYZER_API_KEY   (both required to enable)
//   ANALYZER_ENABLED=false           switch it off
//   ANALYZER_TIMEOUT_MS              default 60000 (a sleeping free-tier instance can take about a minute to wake)

export const isAnalyzerEnabled = (env = process.env) =>
  env.ANALYZER_ENABLED !== "false" && Boolean(env.ANALYZER_URL) && Boolean(env.ANALYZER_API_KEY);

const timeoutMs = () => {
  const n = Number(process.env.ANALYZER_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 60000;
};

// Returns the analyzer's JSON. Failures become AppErrors with stable codes:
//   ANALYZER_DISABLED 503 | ANALYZER_TIMEOUT 504 | ANALYZER_UNAVAILABLE 502 | PAYLOAD_TOO_LARGE 413
export const analyze = async (payload) => {
  if (!isAnalyzerEnabled()) {
    throw new AppError(503, "ANALYZER_DISABLED", "Resume feedback is not available right now.");
  }

  let response;
  try {
    response = await fetch(`${process.env.ANALYZER_URL.replace(/\/$/, "")}/v1/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": process.env.ANALYZER_API_KEY },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs()),
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new AppError(504, "ANALYZER_TIMEOUT", "The feedback service took too long to respond. It may be waking up; try again in a moment.");
    }
    console.error("Analyzer request failed:", error.message);
    throw new AppError(502, "ANALYZER_UNAVAILABLE", "The feedback service is currently unavailable.");
  }

  if (response.status === 413) {
    throw new AppError(413, "PAYLOAD_TOO_LARGE", "This resume has too many bullets to analyze at once.");
  }
  if (!response.ok) {
    // 401/503 mean misconfiguration, 422 means a contract mismatch: log for the operator, generic message for the user.
    console.error("Analyzer returned", response.status);
    throw new AppError(502, "ANALYZER_UNAVAILABLE", "The feedback service is currently unavailable.");
  }
  try {
    return await response.json();
  } catch {
    throw new AppError(502, "ANALYZER_UNAVAILABLE", "The feedback service returned an unexpected response.");
  }
};
