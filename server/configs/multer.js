import multer from "multer";
import { AppError } from "../utils/AppError.js";
import { getMaxUploadBytes } from "../utils/env.js";

const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp"];

// The mimetype is client-declared, so this is a cheap first filter, not proof of content;
// ImageKit performs the real image processing.
const upload = multer({
  storage: multer.diskStorage({}),
  limits: { fileSize: getMaxUploadBytes(), files: 1 },
  fileFilter: (req, file, cb) =>
    ALLOWED_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(new AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PNG, JPEG or WebP images are allowed.")),
});

export default upload;
