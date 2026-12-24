import { z } from "zod";
import { AppError } from "../utils/AppError.js";

// validate({ body, query, params }) with Zod schemas. Parsed values replace req.body / req.params;
// parsed query lands on req.validatedQuery because Express 5 makes req.query read-only.
const validate = (schemas) => (req, res, next) => {
  const issues = [];
  for (const part of ["body", "query", "params"]) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (result.success) {
      if (part === "query") req.validatedQuery = result.data;
      else req[part] = result.data;
    } else {
      for (const i of result.error.issues) {
        issues.push({ path: [part, ...i.path].join("."), message: i.message });
      }
    }
  }
  if (issues.length) {
    return next(new AppError(400, "VALIDATION_ERROR", "Invalid request", issues));
  }
  next();
};

export const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Must be a valid id");

export default validate;
