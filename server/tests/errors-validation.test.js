import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader, RESUME_ID, USER_ID } from "./helpers.js";

const { default: app } = await import("../app.js");
const { default: User } = await import("../models/user.js");
const { default: Resume } = await import("../models/Resume.js");

const errorOf = (res) => res.body.error;

describe("error format", () => {
  test("unknown route -> 404 in the standard shape", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual({ code: "NOT_FOUND", message: "Route not found" });
  });

  test("malformed JSON -> 400 INVALID_JSON (JSON, not an HTML stack trace)", async () => {
    const res = await request(app).post("/api/users/login").set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.type).toMatch(/json/);
    expect(errorOf(res).code).toBe("INVALID_JSON");
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/); // no stack trace
  });

  test("body over the size limit -> 413", async () => {
    const res = await request(app).post("/api/ai/enhance-pro-sum").set(authHeader()).send({ content: "x".repeat(600_000) });
    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe("PAYLOAD_TOO_LARGE");
  });

  test("unexpected errors -> 500 with a generic message, details only in the log", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(Resume, "findOne").mockRejectedValue(new Error("mongo secret connection string"));
    const res = await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(authHeader());
    expect(res.status).toBe(500);
    expect(errorOf(res)).toEqual({ code: "INTERNAL_ERROR", message: "Something went wrong" });
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });

  test("only real faults are logged: not a deliberate 503 and not client mistakes", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const off = await request(app).post("/api/analysis").set(authHeader()).send({ sections: {} });
    expect(off.status).toBe(503);
    expect(off.body.error.code).toBe("ANALYZER_DISABLED");
    expect(log).not.toHaveBeenCalled();

    // client mistakes (malformed JSON, duplicate email, oversized upload) are 4xx and are not logged either
    await request(app).post("/api/users/login").set("Content-Type", "application/json").send("{bad").expect(400);
    expect(log).not.toHaveBeenCalled();

    jest.spyOn(Resume, "findOne").mockRejectedValue(new Error("boom"));
    await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(authHeader()).expect(500);
    expect(log).toHaveBeenCalledTimes(1);
  });

  test("database outage -> 503", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("x");
    err.name = "MongoServerSelectionError";
    jest.spyOn(Resume, "findOne").mockRejectedValue(err);
    const res = await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(authHeader());
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe("DB_UNAVAILABLE");
  });
});

describe("validation", () => {
  test("register: every invalid field is reported with its path", async () => {
    const res = await request(app).post("/api/users/register").send({ name: "", email: "nope", password: "short" });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
    expect(errorOf(res).details.map((d) => d.path).sort()).toEqual(["body.email", "body.name", "body.password"]);
  });

  test.each([
    ["operator object as email", { email: { $ne: null }, password: "x" }],
    ["array as password", { email: "a@b.co", password: ["x"] }],
    ["missing body fields", {}],
    ["overlong password", { email: "a@b.co", password: "p".repeat(200) }],
  ])("login rejects %s before any database call", async (_n, body) => {
    const find = jest.spyOn(User, "findOne");
    const res = await request(app).post("/api/users/login").send(body);
    expect(res.status).toBe(400);
    expect(find).not.toHaveBeenCalled();
  });

  test.each([
    ["get", "get"],
    ["delete", "delete"],
  ])("resume %s with a malformed id -> 400 without touching the database", async (method, path) => {
    const spy = jest.spyOn(Resume, "findOne");
    const res = await request(app)[method](`/api/resumes/${path}/not-an-id`).set(authHeader());
    expect(res.status).toBe(400);
    expect(errorOf(res).details[0].path).toBe("params.resumeId");
    expect(spy).not.toHaveBeenCalled();
  });

  test("public resume with malformed id -> 400", async () => {
    expect((await request(app).get("/api/resumes/public/zzzz")).status).toBe(400);
  });

  test.each([
    ["wrong type", { resumeId: RESUME_ID, resumeData: { public: "yes" } }],
    ["bad id", { resumeId: "1", resumeData: {} }],
    ["oversize field", { resumeId: RESUME_ID, resumeData: { professional_summary: "x".repeat(5001) } }],
    ["too many skills", { resumeId: RESUME_ID, resumeData: { skills: Array(101).fill("a") } }],
  ])("update rejects %s", async (_n, body) => {
    const res = await request(app).put("/api/resumes/update").set(authHeader()).send(body);
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
  });

  test("update strips fields a client must not set (userId, _id, unknown)", async () => {
    jest.spyOn(Resume, "findOneAndUpdate").mockResolvedValue({ _id: RESUME_ID });
    await request(app).put("/api/resumes/update").set(authHeader()).send({
      resumeId: RESUME_ID,
      resumeData: { title: "T", userId: "evil", _id: "evil", isAdmin: true },
    }).expect(200);
    const [filter, update] = Resume.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: RESUME_ID, userId: USER_ID });
    expect(update.$set).toEqual({ title: "T" });
  });

  test("update accepts resumeData as a JSON string (multipart form) too", async () => {
    jest.spyOn(Resume, "findOneAndUpdate").mockResolvedValue({ _id: RESUME_ID });
    await request(app).put("/api/resumes/update").set(authHeader())
      .field("resumeId", RESUME_ID).field("resumeData", JSON.stringify({ title: "From form" })).expect(200);
    expect(Resume.findOneAndUpdate.mock.calls[0][1].$set).toEqual({ title: "From form" });
  });

  test("update with invalid JSON in resumeData -> 400 pointing at the field", async () => {
    const res = await request(app).put("/api/resumes/update").set(authHeader())
      .field("resumeId", RESUME_ID).field("resumeData", "{oops");
    expect(res.status).toBe(400);
    expect(errorOf(res).details[0].path).toBe("body.resumeData");
  });
});

describe("status codes", () => {
  const goodUser = { name: "Ann", email: "ann@example.com", password: "longenough1" };

  test("register: success 201 never returns the password", async () => {
    jest.spyOn(User, "findOne").mockResolvedValue(null);
    jest.spyOn(User, "create").mockImplementation(async (d) => ({ _id: USER_ID, ...d, password: d.password }));
    const res = await request(app).post("/api/users/register").send(goodUser);
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.password).toBeUndefined();
    expect(User.create.mock.calls[0][0].password).not.toBe(goodUser.password); // stored hashed
  });

  test("register: existing email -> 409", async () => {
    jest.spyOn(User, "findOne").mockResolvedValue({ _id: USER_ID });
    const res = await request(app).post("/api/users/register").send(goodUser);
    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe("CONFLICT");
  });

  test("register: duplicate-key race from Mongo -> 409, no Mongo text", async () => {
    jest.spyOn(User, "findOne").mockResolvedValue(null);
    jest.spyOn(User, "create").mockRejectedValue(Object.assign(new Error("E11000 dup key index secret"), { code: 11000 }));
    const res = await request(app).post("/api/users/register").send(goodUser);
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).not.toContain("E11000");
  });

  test.each([
    ["unknown email", null],
    ["wrong password", { _id: USER_ID, comparePassword: async () => false }],
  ])("login: %s -> 401 with one generic message", async (_n, user) => {
    jest.spyOn(User, "findOne").mockResolvedValue(user);
    const res = await request(app).post("/api/users/login").send({ email: "a@b.co", password: "whatever" });
    expect(res.status).toBe(401);
    expect(errorOf(res).message).toBe("Invalid email or password");
  });

  test("login: success returns a token and hides the password", async () => {
    const user = { _id: USER_ID, name: "Ann", password: "hash", comparePassword: async () => true };
    jest.spyOn(User, "findOne").mockResolvedValue(user);
    const res = await request(app).post("/api/users/login").send({ email: "a@b.co", password: "pw" });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.password).toBeUndefined();
  });

  test("deleting or fetching a missing resume -> 404", async () => {
    jest.spyOn(Resume, "findOneAndDelete").mockResolvedValue(null);
    jest.spyOn(Resume, "findOne").mockResolvedValue(null);
    expect((await request(app).delete(`/api/resumes/delete/${RESUME_ID}`).set(authHeader())).status).toBe(404);
    expect((await request(app).get(`/api/resumes/get/${RESUME_ID}`).set(authHeader())).status).toBe(404);
  });

  test("create resume -> 201", async () => {
    jest.spyOn(Resume, "create").mockImplementation(async (d) => ({ _id: RESUME_ID, ...d }));
    const res = await request(app).post("/api/resumes/create").set(authHeader()).send({ title: "  My CV  " });
    expect(res.status).toBe(201);
    expect(Resume.create.mock.calls[0][0]).toEqual({ userId: USER_ID, title: "My CV" });
  });
});
