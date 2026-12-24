import { z } from "zod";

// ponytail: email is trimmed but not lower-cased; lower-casing would lock out existing
// mixed-case accounts. Normalise together with a data migration.
const email = z.string().trim().max(254).pipe(z.email());

export const registerBody = z.object({
  name: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

// Login only checks shape; password rules apply at registration so old accounts still work.
export const loginBody = z.object({
  email,
  password: z.string().min(1).max(72),
});

// Pagination (used from phase 3).
export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
