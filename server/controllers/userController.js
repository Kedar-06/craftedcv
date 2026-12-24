import User from "../models/user.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import Resume from "../models/Resume.js";
import { conflict, notFound, unauthorized } from "../utils/AppError.js";

// Errors are thrown as AppError (or bubble up from Mongoose) and formatted by middlewares/errorHandler.js.
// Express 5 forwards rejected promises from async handlers, so no try/catch is needed here.

const generateToken = (userId) =>
  jwt.sign({ userId }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "7d",
  });

// POST: /api/users/register
export const registerUser = async (req, res) => {
  const { name, email, password } = req.body;

  if (await User.findOne({ email })) throw conflict("User already exists");

  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = await User.create({ name, email, password: hashedPassword });

  const token = generateToken(newUser._id);
  newUser.password = undefined;

  return res.status(201).json({
    message: "User created successfully",
    token,
    user: newUser,
  });
};

// POST: /api/users/login
export const loginUser = async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email });
  if (!user || !(await user.comparePassword(password))) {
    throw unauthorized("Invalid email or password");
  }

  const token = generateToken(user._id);
  user.password = undefined;

  return res.status(200).json({ message: "Login successful", token, user });
};

// GET: /api/users/data
export const getUserById = async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw notFound("User not found!");

  user.password = undefined;
  return res.status(200).json({ user });
};

// GET: /api/users/resumes?page=1&limit=12
// Returns a page of lightweight resume summaries (full documents are loaded by /api/resumes/get/:id).
export const getUserResumes = async (req, res) => {
  const { page, limit } = req.validatedQuery;
  const filter = { userId: req.userId };

  const [resumes, total] = await Promise.all([
    Resume.find(filter)
      .select("title public template accent_color createdAt updatedAt")
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Resume.countDocuments(filter),
  ]);

  return res.status(200).json({
    resumes,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    },
  });
};
