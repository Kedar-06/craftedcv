import fs from "fs";
import { AppError } from "../utils/AppError.js";

export const notFoundHandler = (req, res, next) =>
  next(new AppError(404, "NOT_FOUND", "Route not found"));

// Maps known library errors to AppError-shaped info. Anything unrecognised is a 500
// with a generic message; the real error is logged server-side only.
const normalize = (err) => {
  if (err instanceof AppError) return err;
  if (err.type === "entity.parse.failed")
    return new AppError(400, "INVALID_JSON", "Request body is not valid JSON");
  if (err.type === "entity.too.large")
    return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  if (err.code === "LIMIT_FILE_SIZE")
    return new AppError(413, "FILE_TOO_LARGE", "Image is too large.");
  if (err.name === "MulterError")
    return new AppError(400, "UPLOAD_ERROR", "File upload was rejected");
  if (err.name === "CastError")
    return new AppError(400, "BAD_REQUEST", "Invalid identifier");
  if (err.name === "ValidationError" && err.errors)
    return new AppError(400, "VALIDATION_ERROR", "Invalid request");
  if (err.code === 11000)
    return new AppError(409, "CONFLICT", "Resource already exists");
  if (/^Mongo(Server)?(Selection|Network)/.test(err.name))
    return new AppError(503, "DB_UNAVAILABLE", "Database is unavailable");
  return new AppError(500, "INTERNAL_ERROR", "Something went wrong");
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  // multer writes uploads to disk before validation runs; don't leak the temp file on errors
  if (req.file?.path) fs.unlink(req.file.path, () => {});

  const e = normalize(err);
  // Log real faults only: library errors that end up as 5xx (including a database outage) and 500, 502 and 504.
  // Client mistakes (4xx) and a deliberate 503 from an AppError, such as "analyzer switched off", are expected.
  const isFault = e.status >= 500 && (!(err instanceof AppError) || [500, 502, 504].includes(e.status));
  if (isFault) console.error(`[${req.method} ${req.originalUrl}]`, err);

  const body = { error: { code: e.code, message: e.message } };
  if (e.details) body.error.details = e.details;
  res.status(e.status).json(body);
};
