import { z } from "zod";
import { objectId } from "../middlewares/validate.js";

const str = (max) => z.string().max(max);
const sub = { _id: z.string().optional() }; // client echoes subdocument ids back on save

const experience = z.object({
  ...sub,
  company: str(200).optional(),
  position: str(200).optional(),
  start_date: str(20).optional(),
  end_date: str(20).optional(),
  description: str(5000).optional(),
  is_current: z.boolean().optional(),
});
const project = z.object({
  ...sub,
  name: str(200).optional(),
  type: str(100).optional(),
  description: str(5000).optional(),
});
const education = z.object({
  ...sub,
  institution: str(200).optional(),
  degree: str(200).optional(),
  field: str(200).optional(),
  graduation_date: str(20).optional(),
  gpa: str(20).optional(),
});
const personalInfo = z.object({
  image: str(2048).optional(),
  full_name: str(200).optional(),
  profession: str(200).optional(),
  email: str(254).optional(),
  phone: str(50).optional(),
  location: str(200).optional(),
  linkedin: str(300).optional(),
  website: str(300).optional(),
});

// Unknown keys (_id, userId, __v, timestamps, anything else) are stripped, so a client can't set them.
const resumeData = z.object({
  title: str(200).optional(),
  public: z.boolean().optional(),
  template: str(50).optional(),
  accent_color: str(20).optional(),
  professional_summary: str(5000).optional(),
  skills: z.array(str(100)).max(100).optional(),
  personal_info: personalInfo.optional(),
  experience: z.array(experience).max(50).optional(),
  project: z.array(project).max(50).optional(),
  education: z.array(education).max(50).optional(),
});

// PUT /update arrives either as JSON (resumeData is an object) or multipart (resumeData is a JSON string).
const parseJsonString = (v, ctx) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "Must be valid JSON" });
    return z.NEVER;
  }
};

export const resumeIdParams = z.object({ resumeId: objectId });
export const createBody = z.object({ title: str(200).trim().optional() });
export const updateBody = z.object({
  resumeId: objectId,
  resumeData: z.unknown().transform(parseJsonString).pipe(resumeData),
});
