import { getImageKit } from "../configs/imageKit.js";
import Resume from "../models/Resume.js";
import fs from "fs";
import { AppError, notFound } from "../utils/AppError.js";

// Inputs are validated by schemas/resume.js before these run; errors go to middlewares/errorHandler.js.

// POST: /api/resumes/create
export const createResume = async (req, res) => {
  const newResume = await Resume.create({
    userId: req.userId,
    title: req.body.title,
  });

  return res
    .status(201)
    .json({ message: "Resume created successfully", resume: newResume });
};

// DELETE: /api/resumes/delete/:resumeId
export const deleteResume = async (req, res) => {
  const deleted = await Resume.findOneAndDelete({
    userId: req.userId,
    _id: req.params.resumeId,
  });
  if (!deleted) throw notFound("Resume not found");

  return res.status(200).json({ message: "Resume deleted successfully" });
};

// GET: /api/resumes/get/:resumeId
export const getResumeById = async (req, res) => {
  const resume = await Resume.findOne({
    userId: req.userId,
    _id: req.params.resumeId,
  });
  if (!resume) throw notFound("Resume not found");

  return res.status(200).json({ resume });
};

// GET: /api/resumes/public/:resumeId
export const getPublicResumeById = async (req, res) => {
  // userId is not needed by viewers and would expose the owner's account id
  const resume = await Resume.findOne({
    public: true,
    _id: req.params.resumeId,
  }).select("-userId");
  if (!resume) throw notFound("Resume not found");

  return res.status(200).json({ resume });
};

// PUT: /api/resumes/update  (JSON or multipart with an optional "image" file)
export const updateResume = async (req, res) => {
  const { resumeId, resumeData } = req.body;
  const image = req.file;

  if (image) {
    // Check ownership before spending ImageKit quota on someone else's resume id
    if (!(await Resume.exists({ _id: resumeId, userId: req.userId }))) {
      throw notFound("Resume not found or unauthorized.");
    }
    const stream = fs.createReadStream(image.path);
    stream.on("error", () => {}); // a failed read surfaces through the upload call; never crash the process
    try {
      const response = await getImageKit().files.upload({
        file: stream,
        fileName: `resume_${resumeId}.png`,
        folder: "user-resumes",
        transformation: { pre: `w-300,h-300,fo-face,z-0.75` },
      });
      resumeData.personal_info = {
        ...resumeData.personal_info,
        image: response.url,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("ImageKit upload error:", error.message);
      throw new AppError(502, "IMAGE_UPLOAD_FAILED", "Image upload failed. Please try again.");
    } finally {
      // delete the temp file only once the stream is closed (unlinking mid-open races on some platforms)
      const removeTemp = () => fs.unlink(image.path, () => {});
      if (stream.closed) removeTemp();
      else {
        stream.once("close", removeTemp);
        stream.destroy();
      }
    }
  }

  const updatedResume = await Resume.findOneAndUpdate(
    { _id: resumeId, userId: req.userId },
    { $set: resumeData },
    { returnDocument: "after", runValidators: true },
  );
  if (!updatedResume) throw notFound("Resume not found or unauthorized.");

  return res
    .status(200)
    .json({ message: "Saved successfully!", resume: updatedResume });
};
