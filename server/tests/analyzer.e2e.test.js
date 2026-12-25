import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader } from "./helpers.js";

// Runs only when a real analyzer is reachable (CI starts one; locally: ANALYZER_E2E_URL=http://localhost:8000
// ANALYZER_E2E_KEY=<the analyzer's ANALYZER_API_KEY> npm test). Otherwise these tests are skipped.
const url = process.env.ANALYZER_E2E_URL;
const maybe = url ? describe : describe.skip;

maybe("Node API <-> real Python analyzer", () => {
  let app;
  beforeAll(async () => {
    process.env.ANALYZER_URL = url;
    process.env.ANALYZER_API_KEY = process.env.ANALYZER_E2E_KEY;
    ({ default: app } = await import("../app.js"));
  });

  const draft = {
    sections: {
      skills: ["Python", "Docker"],
      experience: [{ id: "e0", label: "Dev @ Acme", description: "Responsible for the login service\nReduced API latency by 40% by adding Redis caching" }],
    },
    job_description: "Looking for a Python and Kubernetes engineer with Docker experience.",
  };

  test("returns real findings and keyword matches end to end", async () => {
    const res = await request(app).post("/api/analysis").set(authHeader()).send(draft);
    expect(res.status).toBe(200);
    const { bullets, keywords, summary } = res.body.analysis;
    expect(summary.bullets_analyzed).toBe(2);
    expect(bullets[0].findings.map((f) => f.rule_id)).toContain("weak_verb");
    expect(bullets[1].findings.map((f) => f.rule_id)).not.toContain("missing_metric");
    expect(keywords.matched.map((k) => k.term.toLowerCase())).toEqual(expect.arrayContaining(["python", "docker"]));
    expect(keywords.missing.map((k) => k.term.toLowerCase()).join(" ")).toContain("kubernetes");
  });

  test("a wrong shared secret is reported as unavailable, not leaked", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {}); // the failure is the point of this test
    process.env.ANALYZER_API_KEY = "wrong";
    const res = await request(app).post("/api/analysis").set(authHeader()).send(draft);
    process.env.ANALYZER_API_KEY = process.env.ANALYZER_E2E_KEY;
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain("wrong");
  });
});
