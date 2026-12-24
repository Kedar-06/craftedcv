import fs from "fs";
import os from "os";
import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader, RESUME_ID, USER_ID } from "./helpers.js";

process.env.MAX_UPLOAD_MB = "0.001"; // ~1 KB so the size limit is easy to hit; read when the app loads
const { default: app } = await import("../app.js");
const { default: Resume } = await import("../models/Resume.js");
const { getImageKit } = await import("../configs/imageKit.js");

const png = Buffer.from("tiny");
const tmpFiles = () => new Set(fs.readdirSync(os.tmpdir()));
const settle = () => new Promise((r) => setTimeout(r, 150));
const send = (file, type = "image/png") =>
  request(app).put("/api/resumes/update").set(authHeader())
    .field("resumeId", RESUME_ID).field("resumeData", JSON.stringify({ title: "T" }))
    .attach("image", file, { filename: "a.png", contentType: type });

let upload;
beforeEach(() => {
  upload = jest.spyOn(getImageKit().files, "upload").mockResolvedValue({ url: "https://ik.example/x.png" });
  jest.spyOn(Resume, "findOneAndUpdate").mockResolvedValue({ _id: RESUME_ID });
});

test("not the owner: 404, ImageKit is never called, temp file removed", async () => {
  jest.spyOn(Resume, "exists").mockResolvedValue(null);
  const before = tmpFiles();
  const res = await send(png);
  await settle();
  expect(res.status).toBe(404);
  expect(upload).not.toHaveBeenCalled();
  expect([...tmpFiles()].filter((f) => !before.has(f))).toEqual([]);
});

test("owner: uploads, stores the returned URL, scopes the write to the user", async () => {
  jest.spyOn(Resume, "exists").mockResolvedValue({ _id: RESUME_ID });
  const before = tmpFiles();
  const res = await send(png);
  await settle();
  expect(res.status).toBe(200);
  expect(Resume.exists).toHaveBeenCalledWith({ _id: RESUME_ID, userId: USER_ID });
  const [filter, update] = Resume.findOneAndUpdate.mock.calls[0];
  expect(filter).toEqual({ _id: RESUME_ID, userId: USER_ID });
  expect(update.$set.personal_info.image).toBe("https://ik.example/x.png");
  expect([...tmpFiles()].filter((f) => !before.has(f))).toEqual([]);
});

test("ImageKit failure -> 502 without provider text, temp file removed", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(Resume, "exists").mockResolvedValue({ _id: RESUME_ID });
  upload.mockRejectedValue(new Error("secret provider detail"));
  const before = tmpFiles();
  const res = await send(png);
  await settle();
  expect(res.status).toBe(502);
  expect(res.body.error.code).toBe("IMAGE_UPLOAD_FAILED");
  expect(JSON.stringify(res.body)).not.toContain("secret");
  expect([...tmpFiles()].filter((f) => !before.has(f))).toEqual([]);
});

test.each(["text/plain", "application/pdf", "image/svg+xml", "application/x-msdownload"])("rejects %s uploads", async (type) => {
  const before = tmpFiles();
  const res = await send(png, type);
  await settle();
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
  expect(upload).not.toHaveBeenCalled();
  expect([...tmpFiles()].filter((f) => !before.has(f))).toEqual([]);
});

test("oversize image -> 413 and no leftover file", async () => {
  const before = tmpFiles();
  const res = await send(Buffer.alloc(5000, 1));
  await settle();
  expect(res.status).toBe(413);
  expect(res.body.error.code).toBe("FILE_TOO_LARGE");
  expect(upload).not.toHaveBeenCalled();
  expect([...tmpFiles()].filter((f) => !before.has(f))).toEqual([]);
});

test("ImageKit not configured -> 503 for photo upload only; text-only saves still work", async () => {
  jest.spyOn(Resume, "exists").mockResolvedValue({ _id: RESUME_ID });
  const key = process.env.IMAGEKIT_PRIVATE_KEY;
  delete process.env.IMAGEKIT_PRIVATE_KEY;
  try {
    const res = await send(png);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("IMAGE_UPLOAD_UNAVAILABLE");
    const save = await request(app).put("/api/resumes/update").set(authHeader()).send({ resumeId: RESUME_ID, resumeData: { title: "No photo" } });
    expect(save.status).toBe(200);
  } finally {
    process.env.IMAGEKIT_PRIVATE_KEY = key;
  }
});

test("JSON saves never touch ImageKit", async () => {
  await request(app).put("/api/resumes/update").set(authHeader()).send({ resumeId: RESUME_ID, resumeData: { title: "x" } }).expect(200);
  expect(upload).not.toHaveBeenCalled();
});
