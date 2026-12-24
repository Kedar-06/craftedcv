import request from "supertest";
import { jest } from "@jest/globals";
import { authHeader, fakeQuery, USER_ID } from "./helpers.js";

const { default: app } = await import("../app.js");
const { default: Resume } = await import("../models/Resume.js");

const docs = (n) => Array.from({ length: n }, (_, i) => ({ _id: `id${i}`, title: `R${i}` }));
const list = (qs = "") => request(app).get(`/api/users/resumes${qs}`).set(authHeader());
const mockList = (page, total, calls = {}) => {
  jest.spyOn(Resume, "find").mockReturnValue(fakeQuery(page, calls));
  jest.spyOn(Resume, "countDocuments").mockResolvedValue(total);
  return calls;
};

test("defaults: page 1, 12 per page, newest first, only this user's resumes", async () => {
  const calls = mockList(docs(12), 30);
  const res = await list();
  expect(res.status).toBe(200);
  expect(Resume.find).toHaveBeenCalledWith({ userId: USER_ID });
  expect(Resume.countDocuments).toHaveBeenCalledWith({ userId: USER_ID });
  expect(calls).toMatchObject({ skip: 0, limit: 12, sort: { updatedAt: -1, _id: -1 } });
  expect(res.body.pagination).toEqual({ page: 1, limit: 12, total: 30, totalPages: 3, hasMore: true });
  expect(res.body.resumes).toHaveLength(12);
});

test("returns summaries only, not full resume documents", async () => {
  const calls = mockList([], 0);
  await list();
  expect(calls.select).toBe("title public template accent_color createdAt updatedAt");
});

test("later pages skip the right number of records; hasMore is false on the last page", async () => {
  const calls = mockList(docs(12), 30);
  const res = await list("?page=2&limit=12");
  expect(calls).toMatchObject({ skip: 12, limit: 12 });
  expect(res.body.pagination).toMatchObject({ page: 2, hasMore: true });

  const last = mockList(docs(6), 30);
  const res3 = await list("?page=3&limit=12");
  expect(last).toMatchObject({ skip: 24, limit: 12 });
  expect(res3.body.pagination).toMatchObject({ page: 3, totalPages: 3, hasMore: false });
});

test("empty account: empty list, not an error", async () => {
  mockList([], 0);
  const res = await list();
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ resumes: [], pagination: { total: 0, totalPages: 0, hasMore: false } });
});

test("page beyond the end returns an empty page", async () => {
  mockList([], 5);
  const res = await list("?page=9");
  expect(res.body.resumes).toEqual([]);
  expect(res.body.pagination.hasMore).toBe(false);
});

test.each([["limit above the cap", "?limit=51"], ["limit 0", "?limit=0"], ["page 0", "?page=0"], ["negative page", "?page=-1"],
  ["non-numeric", "?page=abc"], ["fractional", "?limit=1.5"], ["huge", "?limit=100000"]])("rejects %s with 400 and never queries", async (_n, qs) => {
  const find = jest.spyOn(Resume, "find");
  const res = await list(qs);
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe("VALIDATION_ERROR");
  expect(find).not.toHaveBeenCalled();
});

test("the maximum page size is allowed", async () => {
  const calls = mockList([], 0);
  expect((await list("?limit=50")).status).toBe(200);
  expect(calls.limit).toBe(50);
});
