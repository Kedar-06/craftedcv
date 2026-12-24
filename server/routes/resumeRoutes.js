import express from "express";
import protect from "../middlewares/authMiddleware.js";
import {
  createResume,
  deleteResume,
  getPublicResumeById,
  getResumeById,
  updateResume,
} from "../controllers/resumeController.js";
import upload from "../configs/multer.js";
import validate from "../middlewares/validate.js";
import { publicLimiter } from "../middlewares/rateLimit.js";
import {
  createBody,
  resumeIdParams,
  updateBody,
} from "../schemas/resume.js";

const resumeRouter = express.Router();

resumeRouter.post("/create", protect, validate({ body: createBody }), createResume);
resumeRouter.put(
  "/update",
  protect,
  upload.single("image"),
  validate({ body: updateBody }),
  updateResume,
);
resumeRouter.delete("/delete/:resumeId", protect, validate({ params: resumeIdParams }), deleteResume);
resumeRouter.get("/get/:resumeId", protect, validate({ params: resumeIdParams }), getResumeById);
resumeRouter.get("/public/:resumeId", publicLimiter, validate({ params: resumeIdParams }), getPublicResumeById);

export default resumeRouter;
