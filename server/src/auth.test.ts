import assert from "node:assert/strict";
import crypto from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import {
  MAX_SESSION_MS,
  TOKEN_LIFETIME_MS,
  createToken,
  refreshedToken,
  verifyToken,
} from "./auth.js";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  process.env.APP_PASSWORD = "test-password";
  process.env.SESSION_SECRET = "a-test-secret-that-is-long-enough";
});

describe("tokens", () => {
  it("round-trips a fresh token", () => {
    const now = 1_000_000_000_000;
    const info = verifyToken(createToken(now, now), now);
    assert.deepEqual(info, { loggedInAt: now, expires: now + TOKEN_LIFETIME_MS });
  });

  it("rejects expired, tampered and malformed tokens", () => {
    const now = 1_000_000_000_000;
    const token = createToken(now, now);
    assert.equal(verifyToken(token, now + TOKEN_LIFETIME_MS + 1), null);
    assert.equal(verifyToken(token.slice(0, -1) + "0", now), null);
    assert.equal(verifyToken(token.replace(/^\d+/, String(now - 1)), now), null);
    assert.equal(verifyToken("garbage", now), null);
    assert.equal(verifyToken("", now), null);
  });

  it("still accepts old two-part tokens until they expire", () => {
    const now = 1_000_000_000_000;
    const expires = String(now + 5 * DAY);
    const info = verifyToken(oldStyleToken(expires), now);
    assert.equal(info?.expires, Number(expires));
    assert.equal(info?.loggedInAt, Number(expires) - TOKEN_LIFETIME_MS);
    assert.equal(verifyToken(oldStyleToken(expires), now + 6 * DAY), null);
  });
});

describe("refresh", () => {
  it("does not refresh a token that was just issued", () => {
    const now = 1_000_000_000_000;
    const info = verifyToken(createToken(now, now), now)!;
    assert.equal(refreshedToken(info, now), null);
    assert.equal(refreshedToken(info, now + DAY / 2), null);
  });

  it("refreshes once it would gain more than a day, keeping the login time", () => {
    const now = 1_000_000_000_000;
    const info = verifyToken(createToken(now, now), now)!;
    const later = now + 2 * DAY;
    const fresh = refreshedToken(info, later);
    assert.ok(fresh);
    const next = verifyToken(fresh, later)!;
    assert.equal(next.loggedInAt, now);
    assert.equal(next.expires, later + TOKEN_LIFETIME_MS);
  });

  it("never extends a session past 90 days from the original login", () => {
    const login = 1_000_000_000_000;
    let now = login;
    let token = createToken(login, now);
    // Use the app every 2 days for 200 days, refreshing whenever the server offers.
    for (let i = 0; i < 100; i++) {
      now += 2 * DAY;
      const info = verifyToken(token, now);
      if (!info) break;
      const fresh = refreshedToken(info, now);
      if (fresh) token = fresh;
    }
    assert.equal(verifyToken(token, login + MAX_SESSION_MS + 1), null);
    assert.ok(now <= login + MAX_SESSION_MS + 2 * DAY + TOKEN_LIFETIME_MS);
  });

  it("upgrades an old token on first refresh without exceeding the cap", () => {
    const now = 1_000_000_000_000;
    const expires = now + 3 * DAY; // logged in 27 days ago
    const info = verifyToken(oldStyleToken(String(expires)), now)!;
    const fresh = refreshedToken(info, now)!;
    const next = verifyToken(fresh, now)!;
    assert.equal(next.loggedInAt, expires - TOKEN_LIFETIME_MS);
    assert.ok(next.expires <= next.loggedInAt + MAX_SESSION_MS);
  });
});

/** A token in the old "<expires>.<signature>" format. */
function oldStyleToken(expires: string): string {
  const sig = crypto
    .createHmac("sha256", process.env.SESSION_SECRET!)
    .update(expires)
    .digest("hex");
  return `${expires}.${sig}`;
}
