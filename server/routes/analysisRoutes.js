import express from "express";
import protect from "../middlewares/authMiddleware.js";
import validate from "../middlewares/validate.js";
import { analysisLimiter } from "../middlewares/rateLimit.js";
import { analysisBody } from "../schemas/analysis.js";
import { analyzeResume } from "../controllers/analysisController.js";

const analysisRouter = express.Router();

analysisRouter.post("/", protect, analysisLimiter, validate({ body: analysisBody }), analyzeResume);

export default analysisRouter;
