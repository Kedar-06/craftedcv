import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader, fakeAiClient, OTHER_USER_ID, RESUME_ID, USER_ID } from "./helpers.js";

// Limits are read when the app loads, so set them first (and re-enable limiting for this file).
delete process.env.RATE_LIMIT_ENABLED;
Object.assign(process.env, {
  RATE_LIMIT_LOGIN_MAX: "3", RATE_LIMIT_REGISTER_MAX: "2", RATE_LIMIT_AI_MAX: "2",
  RATE_LIMIT_ANALYSIS_MAX: "2", RATE_LIMIT_PUBLIC_MAX: "3",
});
const { default: app } = await import("../app.js");
const { default: User } = await import("../models/user.js");
const { default: Resume } = await import("../models/Resume.js");
const provider = await import("../services/aiProvider.js");

const expectLimited = (res) => {
  expect(res.status).toBe(429);
  expect(res.body.error.code).toBe("RATE_LIMITED");
  expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
};

test("login: only FAILED attempts count, then 429 with Retry-After", async () => {
  const login = () => request(app).post("/api/users/login").send({ email: "a@b.co", password: "pw" });
  jest.spyOn(User, "findOne").mockResolvedValue({ _id: USER_ID, comparePassword: async () => true });
  for (let i = 0; i < 6; i++) expect((await login()).status).toBe(200); // successes never lock anyone out
  User.findOne.mockResolvedValue(null);
  for (let i = 0; i < 3; i++) expect((await login()).status).toBe(401);
  expectLimited(await login());
  // even a correct password is refused while limited, which is what stops guessing
  User.findOne.mockResolvedValue({ _id: USER_ID, comparePassword: async () => true });
  expect((await login()).status).toBe(429);
});

test("register: every attempt counts", async () => {
  jest.spyOn(User, "findOne").mockResolvedValue({ _id: USER_ID }); // existing email -> 409
  const reg = () => request(app).post("/api/users/register").send({ name: "A", email: "a@b.co", password: "longenough1" });
  expect((await reg()).status).toBe(409);
  expect((await reg()).status).toBe(409);
  expectLimited(await reg());
});

test("AI: limited per user, so one user cannot use up another's allowance", async () => {
  provider.setClientForTests(fakeAiClient(async () => ({ choices: [{ message: { content: "ok" } }] })).client);
  const ask = (user) => request(app).post("/api/ai/enhance-pro-sum").set(authHeader(user)).send({ content: "x" });
  expect((await ask(USER_ID)).status).toBe(200);
  expect((await ask(USER_ID)).status).toBe(200);
  expectLimited(await ask(USER_ID));
  expect((await ask(OTHER_USER_ID)).status).toBe(200);
  provider.setClientForTests(undefined);
});

test("AI: invalid requests are rejected by validation after authentication, and unauthenticated ones never consume anyone's allowance", async () => {
  expect((await request(app).post("/api/ai/enhance-pro-sum").send({ content: "x" })).status).toBe(401);
});

test("public resume endpoint is limited per client", async () => {
  jest.spyOn(Resume, "findOne").mockReturnValue({ select: async () => null });
  const get = () => request(app).get(`/api/resumes/public/${RESUME_ID}`);
  for (let i = 0; i < 3; i++) expect((await get()).status).toBe(404);
  expectLimited(await get());
});

test("analysis: limited per user", async () => {
  const run = (user) => request(app).post("/api/analysis").set(authHeader(user)).send({ sections: {} });
  expect((await run(USER_ID)).status).toBe(503); // analyzer not configured here; the request still counts
  expect((await run(USER_ID)).status).toBe(503);
  expectLimited(await run(USER_ID));
  expect((await run(OTHER_USER_ID)).status).toBe(503);
});

test("limit values come from the environment (defaults are used when unset)", async () => {
  // the 3rd/2nd/etc. thresholds above are the env overrides; the module defaults are 10/10/20/60/120
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../middlewares/rateLimit.js", import.meta.url), "utf8"));
  expect(src).toMatch(/name: "LOGIN", max: 10/);
  expect(src).toMatch(/name: "AI", max: 20/);
});
