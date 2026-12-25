import ImageKit from "@imagekit/nodejs";
import { AppError } from "../utils/AppError.js";

// Created on first use so the API can boot (and everything except photo upload can work) without ImageKit configured.
let client;
export const getImageKit = () => {
  if (!process.env.IMAGEKIT_PRIVATE_KEY) {
    throw new AppError(503, "IMAGE_UPLOAD_UNAVAILABLE", "Image upload is not configured.");
  }
  client ??= new ImageKit({ privateKey: process.env.IMAGEKIT_PRIVATE_KEY });
  return client;
};
