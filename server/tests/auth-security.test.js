import request from "supertest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { jest } from "@jest/globals";
import { authHeader, OTHER_USER_ID, RESUME_ID, tokenFor, USER_ID } from "./helpers.js";

const { default: app } = await import("../app.js");
const { default: Resume } = await import("../models/Resume.js");
const { default: User } = await import("../models/user.js");
const { getAllowedOrigins, getMaxUploadBytes, getTrustProxy, validateEnv } = await import("../utils/env.js");

describe("token verification", () => {
  const get = (headers) => request(app).get("/api/users/data").set(headers);
  const secret = process.env.JWT_SECRET;
  const forged = {
    "no header": {},
    "wrong scheme": { Authorization: "Basic abc" },
    "garbage token": { Authorization: "Bearer not.a.jwt" },
    "expired token": { Authorization: `Bearer ${tokenFor(USER_ID, { expiresIn: -10 })}` },
    "signed with another secret": { Authorization: `Bearer ${jwt.sign({ userId: USER_ID }, "x".repeat(40))}` },
    "HS512 token (algorithm pinned to HS256)": { Authorization: `Bearer ${jwt.sign({ userId: USER_ID }, secret, { algorithm: "HS512" })}` },
    "alg=none token": { Authorization: `Bearer ${jwt.sign({ userId: USER_ID }, "", { algorithm: "none" })}` },
    "tampered payload": { Authorization: `Bearer ${tokenFor(USER_ID).split(".").map((p, i) => (i === 1 ? Buffer.from(JSON.stringify({ userId: OTHER_USER_ID })).toString("base64url") : p)).join(".")}` },
  };

  test.each(Object.entries(forged))("rejects %s with 401", async (_n, headers) => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await get(headers);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  test("accepts a valid token and loads that user", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({ _id: USER_ID, name: "Ann", password: "hash" });
    const res = await get(authHeader());
    expect(res.status).toBe(200);
    expect(User.findById).toHaveBeenCalledWith(USER_ID);
    expect(res.body.user.password).toBeUndefined();
  });

  test("a valid token for a deleted user -> 404", async () => {
    jest.spyOn(User, "findById").mockResolvedValue(null);
    expect((await get(authHeader())).status).toBe(404);
  });

  test.each([
    ["post", "/api/resumes/create"], ["put", "/api/resumes/update"], ["delete", `/api/resumes/delete/${RESUME_ID}`],
    ["get", `/api/resumes/get/${RESUME_ID}`], ["get", "/api/users/resumes"], ["post", "/api/ai/enhance-pro-sum"],
    ["post", "/api/ai/enhance-job-desc"], ["post", "/api/ai/upload-resume"], ["post", "/api/analysis"],
  ])("%s %s requires authentication", async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });
});

describe("resource ownership (in-memory fake of the resume collection)", () => {
  let store;
  beforeEach(() => {
    store = [{ _id: RESUME_ID, userId: USER_ID, title: "Mine", public: false }];
    const find = (f) => store.find((r) => Object.entries(f).every(([k, v]) => r[k] === v));
    // like a Mongoose query: awaitable, and chainable with .select()
    jest.spyOn(Resume, "findOne").mockImplementation((f) => {
      const result = find(f) ?? null;
      return Object.assign(Promise.resolve(result), { select: async () => result });
    });
    jest.spyOn(Resume, "findOneAndDelete").mockImplementation(async (f) => {
      const r = find(f);
      if (r) store = store.filter((x) => x !== r);
      return r ?? null;
    });
    jest.spyOn(Resume, "findOneAndUpdate").mockImplementation(async (f, u) => {
      const r = find(f);
      return r ? Object.assign(r, u.$set) : null;
    });
  });

  test("the owner can read, update and delete", async () => {
    expect((await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(authHeader(USER_ID))).status).toBe(200);
    const upd = await request(app).put("/api/resumes/update").set(authHeader(USER_ID)).send({ resumeId: RESUME_ID, resumeData: { title: "New" } });
    expect(upd.status).toBe(200);
    expect(store[0].title).toBe("New");
    expect((await request(app).delete(`/api/resumes/delete/${RESUME_ID}`).set(authHeader(USER_ID))).status).toBe(200);
    expect(store).toHaveLength(0);
  });

  test("another user gets 404 on read, update and delete, and nothing changes", async () => {
    const other = authHeader(OTHER_USER_ID);
    expect((await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(other)).status).toBe(404);
    expect((await request(app).put("/api/resumes/update").set(other).send({ resumeId: RESUME_ID, resumeData: { title: "Hacked" } })).status).toBe(404);
    expect((await request(app).delete(`/api/resumes/delete/${RESUME_ID}`).set(other)).status).toBe(404);
    expect(store).toEqual([{ _id: RESUME_ID, userId: USER_ID, title: "Mine", public: false }]);
  });

  test("a user cannot make someone else's resume public or reassign it", async () => {
    await request(app).put("/api/resumes/update").set(authHeader(OTHER_USER_ID)).send({ resumeId: RESUME_ID, resumeData: { public: true, userId: OTHER_USER_ID } }).expect(404);
    expect(store[0]).toMatchObject({ userId: USER_ID, public: false });
  });

  test("a client cannot reassign ownership on its own resume either", async () => {
    await request(app).put("/api/resumes/update").set(authHeader(USER_ID)).send({ resumeId: RESUME_ID, resumeData: { userId: OTHER_USER_ID, title: "ok" } }).expect(200);
    expect(store[0].userId).toBe(USER_ID);
  });

  test("public endpoint: private resumes are 404, public ones omit userId, no login needed", async () => {
    expect((await request(app).get(`/api/resumes/public/${RESUME_ID}`)).status).toBe(404);
    const select = jest.fn(async () => ({ title: "Mine" }));
    Resume.findOne.mockImplementation(() => ({ select }));
    const res = await request(app).get(`/api/resumes/public/${RESUME_ID}`);
    expect(res.status).toBe(200);
    expect(Resume.findOne).toHaveBeenLastCalledWith({ public: true, _id: RESUME_ID });
    expect(select).toHaveBeenCalledWith("-userId");
  });
});

describe("CORS and headers", () => {
  const preflight = (origin) => request(app).options("/api/users/login").set("Origin", origin).set("Access-Control-Request-Method", "POST");

  test("allowed origin gets CORS headers", async () => {
    expect((await preflight("https://good.example")).headers["access-control-allow-origin"]).toBe("https://good.example");
  });
  test.each(["https://evil.example", "http://good.example", "https://good.example.evil.com", "null"])("origin %s is not allowed", async (origin) => {
    expect((await preflight(origin)).headers["access-control-allow-origin"]).toBeUndefined();
  });
  test("simple cross-origin request from a stranger gets no CORS header", async () => {
    const res = await request(app).post("/api/users/login").set("Origin", "https://evil.example").send({});
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
  test("requests without an Origin (curl, server-to-server) still work", async () => {
    expect((await request(app).get("/")).status).toBe(200);
  });
  test("security headers present, x-powered-by removed", async () => {
    const res = await request(app).get("/");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("health check", () => {
  test("503 while the database is not connected, 200 when it is", async () => {
    expect((await request(app).get("/health")).status).toBe(503);
    // readyState is a non-configurable getter backed by _readyState, so set the backing field (1 = connected)
    const original = mongoose.connection._readyState;
    mongoose.connection._readyState = 1;
    try {
      const ok = await request(app).get("/health");
      expect(ok.status).toBe(200);
      expect(ok.body).toEqual({ status: "ok", db: "up" });
    } finally {
      mongoose.connection._readyState = original;
    }
  });
  test("is public and leaks nothing about the configuration", async () => {
    expect(JSON.stringify((await request(app).get("/health")).body)).not.toMatch(/mongodb|secret|key/i);
  });
});

describe("environment helpers", () => {
  test("validateEnv", () => {
    expect(() => validateEnv({})).toThrow(/MONGODB_URI/);
    expect(() => validateEnv({ MONGODB_URI: "m", JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
    expect(() => validateEnv({ MONGODB_URI: "m", JWT_SECRET: "x".repeat(32) })).not.toThrow();
  });
  test("getAllowedOrigins", () => {
    expect(getAllowedOrigins({ CORS_ORIGINS: "https://a.com/, https://b.com" })).toEqual(["https://a.com", "https://b.com"]);
    expect(getAllowedOrigins({ NODE_ENV: "production" })).toEqual([]);
    expect(getAllowedOrigins({})).toEqual(["http://localhost:5173"]);
  });
  test("getTrustProxy", () => {
    expect(getTrustProxy({ TRUST_PROXY: "1" })).toBe(1);
    expect(getTrustProxy({ TRUST_PROXY: "abc" })).toBe(false);
    expect(getTrustProxy({})).toBe(false);
  });
  test("getMaxUploadBytes is always an integer (busboy only enforces integer limits)", () => {
    expect(getMaxUploadBytes({})).toBe(5 * 1024 * 1024);
    expect(Number.isInteger(getMaxUploadBytes({ MAX_UPLOAD_MB: "0.001" }))).toBe(true);
    expect(getMaxUploadBytes({ MAX_UPLOAD_MB: "-3" })).toBe(5 * 1024 * 1024);
  });
});
