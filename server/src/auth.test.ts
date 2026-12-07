import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import { createRequireUser } from "./auth.js";

const fakeDb = {} as SupabaseClient;
const requireUser = createRequireUser({
  verifyToken: async (token) => (token === "good" ? "user-1" : null),
  createUserClient: () => fakeDb,
});

async function run(header?: string) {
  const req = { header: () => header } as unknown as Request;
  let status = 0;
  let nextCalled = false;
  const res = { status: (s: number) => ((status = s), { json: () => {} }) } as unknown as Response;
  await requireUser(req, res, () => (nextCalled = true));
  return { req, status, nextCalled };
}

describe("requireUser", () => {
  it("rejects a request with no token or a bad one, without continuing", async () => {
    for (const header of [undefined, "Basic abc", "Bearer bad"]) {
      const { status, nextCalled } = await run(header);
      assert.equal(status, 401);
      assert.equal(nextCalled, false);
    }
  });

  it("gives the route the user's id and a client that acts as them", async () => {
    const { req, nextCalled } = await run("Bearer good");
    assert.equal(nextCalled, true);
    assert.equal(req.userId, "user-1");
    assert.equal(req.db, fakeDb);
  });
});
