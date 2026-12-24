// Startup checks and small env parsers. validateEnv() runs from server.js only, so tests can import app.js freely.
export const validateEnv = (env = process.env) => {
  const problems = [];
  if (!env.MONGODB_URI) problems.push("MONGODB_URI is not set");
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    problems.push("JWT_SECRET must be set and at least 32 characters long");
  }
  if (problems.length) {
    throw new Error(`Invalid environment configuration:\n - ${problems.join("\n - ")}`);
  }
};

// CORS_ORIGINS="https://app.example.com,https://other.example.com" (exact matches, no wildcards).
// Unset: localhost dev origin outside production, nothing allowed in production.
export const getAllowedOrigins = (env = process.env) => {
  if (env.CORS_ORIGINS) {
    return env.CORS_ORIGINS.split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  }
  return env.NODE_ENV === "production" ? [] : ["http://localhost:5173"];
};

// TRUST_PROXY = number of reverse-proxy hops in front of the app (0/unset = none).
export const getTrustProxy = (env = process.env) => {
  const n = Number(env.TRUST_PROXY);
  return Number.isInteger(n) && n > 0 ? n : false;
};

export const getMaxUploadBytes = (env = process.env) => {
  const mb = Number(env.MAX_UPLOAD_MB);
  // must be an integer: busboy only enforces the limit when the byte count equals it exactly
  return Math.max(1, Math.floor((Number.isFinite(mb) && mb > 0 ? mb : 5) * 1024 * 1024));
};
