import jwt from "jsonwebtoken";
import { jest } from "@jest/globals";

export const USER_ID = "64b000000000000000000001";
export const OTHER_USER_ID = "64b000000000000000000002";
export const RESUME_ID = "64b0000000000000000000aa";

export const tokenFor = (userId = USER_ID, opts = {}) =>
  jwt.sign({ userId }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h", ...opts });

export const authHeader = (userId) => ({ Authorization: `Bearer ${tokenFor(userId)}` });

// Fake of Mongoose's chainable query: find().select().sort().skip().limit() -> awaits to `docs`.
export const fakeQuery = (docs, calls = {}) => {
  const q = {};
  for (const m of ["select", "sort", "skip", "limit"]) {
    q[m] = jest.fn((arg) => {
      calls[m] = arg;
      return m === "limit" ? Promise.resolve(docs) : q;
    });
  }
  return q;
};

// A fake OpenAI client whose create() is a jest mock.
export const fakeAiClient = (impl) => {
  const create = jest.fn(impl);
  return { create, client: { chat: { completions: { create } } } };
};
