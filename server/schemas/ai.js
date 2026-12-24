import { z } from "zod";

export const enhanceSummaryBody = z.object({
  content: z.string().trim().min(1).max(4000),
});

export const enhanceJobDescBody = z.object({
  content: z.string().trim().min(1).max(4000),
  position: z.string().trim().max(200).optional(),
  company: z.string().trim().max(200).optional(),
});

export const uploadResumeBody = z.object({
  resumeText: z.string().trim().min(1).max(60000),
  title: z.string().trim().max(200).optional(),
});
