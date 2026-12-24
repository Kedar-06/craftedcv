import express from "express";
import {
  getUserById,
  getUserResumes,
  loginUser,
  registerUser,
} from "../controllers/userController.js";
import protect from "../middlewares/authMiddleware.js";
import validate from "../middlewares/validate.js";
import { loginLimiter, registerLimiter } from "../middlewares/rateLimit.js";
import { listQuery, loginBody, registerBody } from "../schemas/user.js";

const userRouter = express.Router();

userRouter.post("/register", registerLimiter, validate({ body: registerBody }), registerUser);
userRouter.post("/login", loginLimiter, validate({ body: loginBody }), loginUser);
userRouter.get("/data", protect, getUserById);
userRouter.get("/resumes", protect, validate({ query: listQuery }), getUserResumes);

export default userRouter;
