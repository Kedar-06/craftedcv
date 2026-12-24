import jwt from "jsonwebtoken";
import { unauthorized } from "../utils/AppError.js";

const protect = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(unauthorized("Unauthorized: No token provided"));
  }

  try {
    const decoded = jwt.verify(authHeader.split(" ")[1], process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    req.userId = decoded.userId;
    next();
  } catch (error) {
    console.error("Auth Middleware Error:", error.message);
    next(unauthorized("Unauthorized: Invalid token"));
  }
};

export default protect;
