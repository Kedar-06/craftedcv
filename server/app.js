import express from "express";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import { getAllowedOrigins, getTrustProxy } from "./utils/env.js";
import userRouter from "./routes/userRoutes.js";
import resumeRouter from "./routes/resumeRoutes.js";
import aiRouter from "./routes/aiRoutes.js";
import analysisRouter from "./routes/analysisRoutes.js";
import { isAiAvailable } from "./services/aiProvider.js";
import { isAnalyzerEnabled } from "./services/analyzerClient.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";

// The Express app, with no side effects on import (no DB, no listen) so tests can load it.
const app = express();

const allowedOrigins = getAllowedOrigins();
app.set("trust proxy", getTrustProxy()); // needed for per-client IPs behind a proxy such as Render's
app.use(helmet());
// Requests with no Origin header (curl, server-to-server, same-origin) pass; browsers from other
// origins get no CORS headers and are blocked by the browser.
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)) }));
app.use(express.json({ limit: "512kb" }));

app.get("/", (req, res) => res.send("Server is live..."));

// Health check for the hosting platform: 200 only when the database connection is up.
app.get("/health", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? "ok" : "unavailable", db: dbUp ? "up" : "down" });
});
app.use("/api/users", userRouter);
app.use("/api/resumes", resumeRouter);
app.use("/api/ai", aiRouter);
app.use("/api/analysis", analysisRouter);

// Tells the frontend which optional features are switched on, so it can show a clear notice instead of
// a broken button. Reports configuration only (no secrets); it does not probe the providers.
app.get("/api/features", (req, res) =>
  res.json({ ai: { enabled: isAiAvailable() }, analyzer: { enabled: isAnalyzerEnabled() } }),
);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
