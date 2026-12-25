import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

// Starts the real server.js in an empty temporary folder to check the message you get when its settings are wrong.
const serverFile = fileURLToPath(new URL("../server.js", import.meta.url));

const start = (files = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "startup-"));
  try {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    const env = { ...process.env };
    delete env.MONGODB_URI;
    delete env.JWT_SECRET;
    const r = spawnSync(process.execPath, [serverFile], { cwd: dir, env, encoding: "utf8", timeout: 30000 });
    return { code: r.status, err: r.stderr, dir };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

describe("starting the server with wrong settings", () => {
  test("no .env file: exits with code 1 and says where it looked", () => {
    const r = start();
    expect(r.code).toBe(1);
    expect(r.err).toContain("MONGODB_URI is not set");
    expect(r.err).toContain("No .env file was found at");
    expect(r.err).toContain(path.join(r.dir, ".env"));
    expect(r.err).not.toContain("at file:///"); // no stack trace
  }, 30000);

  test(".env exists but the values are empty: says the file was found", () => {
    const r = start({ ".env": "MONGODB_URI=\nJWT_SECRET=\n" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("exists, but the values listed above are missing or empty");
    expect(r.err).not.toContain("No .env file was found");
  }, 30000);

  test(".env saved as UTF-16: says so", () => {
    const text = "MONGODB_URI=mongodb://127.0.0.1:1\nJWT_SECRET=" + "x".repeat(40) + "\n";
    const r = start({ ".env": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]) });
    expect(r.code).toBe(1);
    expect(r.err).toContain("saved as UTF-16");
  }, 30000);

  test("a too-short JWT_SECRET is rejected with the generator command", () => {
    const r = start({ ".env": "MONGODB_URI=mongodb://127.0.0.1:1\nJWT_SECRET=short\n" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("JWT_SECRET must be set and at least 32 characters long");
    expect(r.err).toContain("randomBytes(32)");
  }, 30000);
});
