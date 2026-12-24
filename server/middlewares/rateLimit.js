import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";

// Rate limiters. Every limit is configurable: RATE_LIMIT_<NAME>_MAX and RATE_LIMIT_<NAME>_WINDOW_MIN
// (e.g. RATE_LIMIT_AI_MAX=20). RATE_LIMIT_ENABLED=false turns them all off.
// Counters are in memory: they reset when the process restarts or sleeps (free-tier Render) and are
// per instance. That is fine for one instance; use a shared store (e.g. Redis) before scaling out.

const num = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

const makeLimiter = ({ name, max, windowMin, message, byUser = false, countOnlyFailures = false }) => {
  if (process.env.RATE_LIMIT_ENABLED === "false") return (req, res, next) => next();
  const prefix = `RATE_LIMIT_${name}`;
  return rateLimit({
    windowMs: num(process.env[`${prefix}_WINDOW_MIN`], windowMin) * 60 * 1000,
    limit: num(process.env[`${prefix}_MAX`], max),
    standardHeaders: "draft-7", // RateLimit-* and Retry-After headers
    legacyHeaders: false,
    skipSuccessfulRequests: countOnlyFailures,
    // Per user on authenticated routes (runs after `protect`), otherwise per client IP.
    keyGenerator: (req) => (byUser && req.userId ? `user:${req.userId}` : ipKeyGenerator(req.ip)),
    handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", message)),
  });
};

// Defaults are starting points, not measured values: tune them once the real provider quota is known.
export const loginLimiter = makeLimiter({
  name: "LOGIN", max: 10, windowMin: 15, countOnlyFailures: true,
  message: "Too many failed login attempts. Please try again later.",
});
export const registerLimiter = makeLimiter({
  name: "REGISTER", max: 10, windowMin: 60,
  message: "Too many sign-ups from this network. Please try again later.",
});
export const aiLimiter = makeLimiter({
  name: "AI", max: 20, windowMin: 60, byUser: true,
  message: "AI suggestion limit reached. Please try again later.",
});
export const analysisLimiter = makeLimiter({
  name: "ANALYSIS", max: 60, windowMin: 15, byUser: true,
  message: "Too many analysis requests. Please slow down.",
});
export const publicLimiter = makeLimiter({
  name: "PUBLIC", max: 120, windowMin: 1,
  message: "Too many requests. Please slow down.",
});
