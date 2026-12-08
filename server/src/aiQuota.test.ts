import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { createAiQuota } from "./aiQuota.js";

async function run(use: (id: string) => Promise<boolean>) {
  let status = 0;
  let message = "";
  let nextCalled = false;
  const res = {
    status: (s: number) => ((status = s), { json: (b: { error: string }) => (message = b.error) }),
  } as unknown as Response;
  console.error = () => {}; // expected in the failure test
  await createAiQuota(use, 50)({ userId: "u1" } as Request, res, () => (nextCalled = true));
  return { status, message, nextCalled };
}

describe("aiQuota", () => {
  it("lets a request through while the person is under their limit", async () => {
    const { nextCalled, status } = await run(async () => true);
    assert.equal(nextCalled, true);
    assert.equal(status, 0);
  });

  it("answers 429 with the limit once it is used up", async () => {
    const { nextCalled, status, message } = await run(async () => false);
    assert.equal(nextCalled, false);
    assert.equal(status, 429);
    assert.match(message, /50 AI requests/);
  });

  it("refuses (503) instead of allowing unlimited use when the count can't be checked", async () => {
    const { nextCalled, status } = await run(async () => {
      throw new Error("db down");
    });
    assert.equal(nextCalled, false);
    assert.equal(status, 503);
  });
});
