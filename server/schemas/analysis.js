import { z } from "zod";

const item = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(200).optional(),
  description: z.string().max(5000).default(""),
});

// The current draft (including unsaved edits) as sent by the builder. Mirrors analyzer/app/schemas.py.
export const analysisBody = z.object({
  sections: z.object({
    summary: z.string().max(5000).default(""),
    skills: z.array(z.string().max(100)).max(100).default([]),
    experience: z.array(item).max(50).default([]),
    project: z.array(item).max(50).default([]),
  }),
  job_description: z.string().max(20000).optional(),
});
