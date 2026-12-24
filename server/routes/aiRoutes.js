import express from "express";
import protect from "../middlewares/authMiddleware.js";
import validate from "../middlewares/validate.js";
import { aiLimiter } from "../middlewares/rateLimit.js";
import { enhanceJobDescBody, enhanceSummaryBody, uploadResumeBody } from "../schemas/ai.js";
import {
  enhanceJobDescription,
  enhanceProfessionalSummary,
  uploadResume,
} from "../controllers/aiController.js";

const aiRouter = express.Router();

aiRouter.post("/enhance-pro-sum", protect, aiLimiter, validate({ body: enhanceSummaryBody }), enhanceProfessionalSummary);
aiRouter.post("/enhance-job-desc", protect, aiLimiter, validate({ body: enhanceJobDescBody }), enhanceJobDescription);
aiRouter.post("/upload-resume", protect, aiLimiter, validate({ body: uploadResumeBody }), uploadResume);

export default aiRouter;
