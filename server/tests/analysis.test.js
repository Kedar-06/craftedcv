import http from "http";
import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader, fakeAiClient } from "./helpers.js";

const { default: app } = await import("../app.js");
const provider = await import("../services/aiProvider.js");

// A real HTTP server standing in for the Python analyzer, so timeouts and refused connections are genuine.
let stub, stubUrl, behaviour, received;
const ANALYZER_KEY = "shared-secret-for-tests";
beforeAll(async () => {
  stub = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received = { method: req.method, url: req.url, headers: req.headers, body: body && JSON.parse(body) };
      behaviour(req, res);
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  stubUrl = `http://127.0.0.1:${stub.address().port}`;
});
afterAll(() => new Promise((r) => stub.close(r)));

const json = (status, obj) => (req, res) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const OK = { analyzer_version: "0.1.0", rules_version: "1", mode: "lite", summary: { bullets_analyzed: 1, bullets_with_findings: 1, findings_by_rule: { weak_verb: 1 } }, bullets: [], keywords: null };
const payload = { sections: { summary: "s", skills: ["Python"], experience: [{ id: "e0", description: "Helped the team" }] }, job_description: "Python dev" };
const analyze = (body = payload, headers = authHeader()) => request(app).post("/api/analysis").set(headers).send(body);

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  process.env.ANALYZER_URL = stubUrl;
  process.env.ANALYZER_API_KEY = ANALYZER_KEY;
  delete process.env.ANALYZER_ENABLED;
  delete process.env.ANALYZER_TIMEOUT_MS;
  behaviour = json(200, OK);
  received = undefined;
});
afterEach(() => {
  for (const k of ["ANALYZER_URL", "ANALYZER_API_KEY", "ANALYZER_ENABLED", "ANALYZER_TIMEOUT_MS", "AI_ENABLED"]) delete process.env[k];
  provider.setClientForTests(undefined);
});

describe("backend -> analyzer integration", () => {
  test("forwards the validated draft with the shared secret and returns the analysis", async () => {
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.analysis).toEqual(OK);
    expect(received).toMatchObject({ method: "POST", url: "/v1/analyze" });
    expect(received.headers["x-api-key"]).toBe(ANALYZER_KEY);
    expect(received.body).toEqual({ sections: { summary: "s", skills: ["Python"], experience: [{ id: "e0", description: "Helped the team" }], project: [] }, job_description: "Python dev" });
  });

  test("unknown fields from the client are not forwarded", async () => {
    await analyze({ ...payload, evil: 1, sections: { ...payload.sections, token: "x" } }).expect(200);
    expect(received.body).not.toHaveProperty("evil");
    expect(received.body.sections).not.toHaveProperty("token");
  });

  test("a trailing slash on ANALYZER_URL is fine", async () => {
    process.env.ANALYZER_URL = `${stubUrl}/`;
    await analyze().expect(200);
    expect(received.url).toBe("/v1/analyze");
  });

  test("the analyzer URL and key are never exposed to the client", async () => {
    behaviour = json(500, { detail: `boom ${ANALYZER_KEY} ${stubUrl}` });
    const texts = [(await analyze()).text, (await request(app).get("/api/features")).text];
    for (const t of texts) { expect(t).not.toContain(ANALYZER_KEY); expect(t).not.toContain(stubUrl); }
  });
});

describe("analyzer failures degrade to clear errors", () => {
  test.each([
    ["analyzer 500", json(500, { detail: "x" }), 502, "ANALYZER_UNAVAILABLE"],
    ["analyzer rejects our key (401)", json(401, { detail: "bad key" }), 502, "ANALYZER_UNAVAILABLE"],
    ["analyzer not configured (503)", json(503, {}), 502, "ANALYZER_UNAVAILABLE"],
    ["contract mismatch (422)", json(422, {}), 502, "ANALYZER_UNAVAILABLE"],
    ["too many bullets (413)", json(413, {}), 413, "PAYLOAD_TOO_LARGE"],
    ["non-JSON body", (req, res) => { res.writeHead(200); res.end("<html>oops</html>"); }, 502, "ANALYZER_UNAVAILABLE"],
  ])("%s -> %i %s", async (_n, b, status, code) => {
    behaviour = b;
    const res = await analyze();
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
  });

  test("slow analyzer -> 504 ANALYZER_TIMEOUT after ANALYZER_TIMEOUT_MS", async () => {
    process.env.ANALYZER_TIMEOUT_MS = "150";
    behaviour = () => {}; // never answers
    const t = Date.now();
    const res = await analyze();
    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe("ANALYZER_TIMEOUT");
    expect(Date.now() - t).toBeLessThan(3000);
  });

  test("connection refused -> 502", async () => {
    process.env.ANALYZER_URL = "http://127.0.0.1:1"; // nothing listens here
    const res = await analyze();
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("ANALYZER_UNAVAILABLE");
  });

  test.each([["URL missing", { ANALYZER_URL: undefined }], ["key missing", { ANALYZER_API_KEY: undefined }], ["switched off", { ANALYZER_ENABLED: "false" }]])("%s -> 503 ANALYZER_DISABLED, no outbound call", async (_n, env) => {
    for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
    const res = await analyze();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("ANALYZER_DISABLED");
    expect(received).toBeUndefined();
  });
});

describe("request validation", () => {
  test.each([
    ["missing sections", {}],
    ["description too long", { sections: { experience: [{ id: "e", description: "x".repeat(5001) }] } }],
    ["item without id", { sections: { experience: [{ description: "x" }] } }],
    ["too many experience items", { sections: { experience: Array.from({ length: 51 }, (_, i) => ({ id: `e${i}`, description: "x" })) } }],
    ["job description too long", { sections: {}, job_description: "x".repeat(20001) }],
    ["skills not an array", { sections: { skills: "python" } }],
  ])("%s -> 400 and the analyzer is not called", async (_n, body) => {
    const res = await analyze(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(received).toBeUndefined();
  });

  test("unauthenticated -> 401", async () => {
    expect((await analyze(payload, {})).status).toBe(401);
  });

  test("an empty draft is accepted", async () => {
    await analyze({ sections: {} }).expect(200);
  });
});

describe("LLM-independent fallback (acceptance requirement)", () => {
  const enhance = () => request(app).post("/api/ai/enhance-pro-sum").set(authHeader()).send({ content: "I am a dev" });
  const features = async () => (await request(app).get("/api/features")).body;

  test("AI switched off: suggestions return AI_DISABLED, but analysis still works", async () => {
    process.env.AI_ENABLED = "false";
    expect(await features()).toEqual({ ai: { enabled: false }, analyzer: { enabled: true } });
    const ai = await enhance();
    expect(ai.status).toBe(503);
    expect(ai.body.error.code).toBe("AI_DISABLED");
    const analysis = await analyze();
    expect(analysis.status).toBe(200);
    expect(analysis.body.analysis.bullets).toBeDefined();
  });

  test("AI provider rate limited: analysis is unaffected", async () => {
    provider.setClientForTests(fakeAiClient(async () => { throw Object.assign(new Error("x"), { status: 429 }); }).client);
    expect((await enhance()).body.error.code).toBe("AI_RATE_LIMITED");
    expect((await analyze()).status).toBe(200);
  });

  test("AI provider down: analysis is unaffected", async () => {
    provider.setClientForTests(fakeAiClient(async () => { throw Object.assign(new Error("x"), { status: 503 }); }).client);
    expect((await enhance()).status).toBe(502);
    expect((await analyze()).status).toBe(200);
  });

  test("analyzer down: AI suggestions are unaffected and the API stays up", async () => {
    process.env.ANALYZER_URL = "http://127.0.0.1:1";
    provider.setClientForTests(fakeAiClient(async () => ({ choices: [{ message: { content: "Nice." } }] })).client);
    expect((await analyze()).status).toBe(502);
    expect((await enhance()).body.enhancedContent).toBe("Nice.");
    expect((await request(app).get("/")).status).toBe(200);
  });

  test("both off: the app still serves resumes and tells the UI what is unavailable", async () => {
    process.env.AI_ENABLED = "false";
    delete process.env.ANALYZER_URL;
    expect(await features()).toEqual({ ai: { enabled: false }, analyzer: { enabled: false } });
    expect((await request(app).get("/")).status).toBe(200);
  });
});
