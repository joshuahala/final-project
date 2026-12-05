import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

// Shared-password auth for a single-user app.
// - APP_PASSWORD: the password. If unset (local development only), auth is disabled.
// - SESSION_SECRET: random string used to sign login tokens. Required when auth is on.
//
// Tokens slide: while the app is in use the server hands back a fresh token (X-Refresh-Token
// header), so you are only signed out after 30 days of inactivity. The original login time
// is kept in the token, and a session can never be extended past 90 days in total.

export const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const MAX_SESSION_MS = 90 * 24 * 60 * 60 * 1000; // 90 days from the original login
const REFRESH_MIN_GAIN_MS = 24 * 60 * 60 * 1000; // only refresh when it extends by > 1 day

function config() {
  return {
    password: process.env.APP_PASSWORD,
    secret: process.env.SESSION_SECRET,
  };
}

export function authEnabled(): boolean {
  return Boolean(config().password);
}

/** Call once at startup. Fails fast on an unsafe production configuration. */
export function assertAuthConfig(): void {
  const { password, secret } = config();
  if (process.env.NODE_ENV === "production" && !password) {
    throw new Error("APP_PASSWORD must be set in production.");
  }
  if (password && (!secret || secret.length < 16)) {
    throw new Error("SESSION_SECRET (at least 16 characters) is required when APP_PASSWORD is set.");
  }
  if (!password) {
    console.warn("APP_PASSWORD is not set: authentication is DISABLED (development only).");
  }
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", config().secret!).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

type TokenInfo = {
  /** When the original login happened (ms since epoch). */
  loggedInAt: number;
  /** When this token stops working (ms since epoch). */
  expires: number;
};

/**
 * Token formats:
 *   v2: "<loggedInAt>.<expires>.<signature>"
 *   v1: "<expires>.<signature>"  (older tokens; still accepted until they expire)
 */
export function createToken(loggedInAt: number = Date.now(), now: number = Date.now()): string {
  const expires = Math.min(now + TOKEN_LIFETIME_MS, loggedInAt + MAX_SESSION_MS);
  const payload = `${loggedInAt}.${expires}`;
  return `${payload}.${sign(payload)}`;
}

/** Returns the token's contents if the signature is valid and it hasn't expired, else null. */
export function verifyToken(token: string, now: number = Date.now()): TokenInfo | null {
  const parts = token.split(".");
  let info: TokenInfo;
  let payload: string;
  let signature: string;

  if (parts.length === 3) {
    payload = `${parts[0]}.${parts[1]}`;
    signature = parts[2];
    info = { loggedInAt: Number(parts[0]), expires: Number(parts[1]) };
  } else if (parts.length === 2) {
    payload = parts[0];
    signature = parts[1];
    const expires = Number(parts[0]);
    // Old tokens don't record the login time; it was exactly one lifetime before expiry.
    info = { loggedInAt: expires - TOKEN_LIFETIME_MS, expires };
  } else {
    return null;
  }

  if (!signature || !Number.isFinite(info.loggedInAt) || !Number.isFinite(info.expires)) return null;
  if (!(info.expires > now)) return null;
  if (!safeEqual(signature, sign(payload))) return null;
  return info;
}

/** A replacement token if this one is worth refreshing (it would last > 1 day longer), else null. */
export function refreshedToken(info: TokenInfo, now: number = Date.now()): string | null {
  const next = Math.min(now + TOKEN_LIFETIME_MS, info.loggedInAt + MAX_SESSION_MS);
  if (next - info.expires <= REFRESH_MIN_GAIN_MS) return null;
  return createToken(info.loggedInAt, now);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!authEnabled()) return next();
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const info = token ? verifyToken(token) : null;
  if (!info) return res.status(401).json({ error: "Not signed in" });

  const fresh = refreshedToken(info);
  if (fresh) res.setHeader("X-Refresh-Token", fresh);
  next();
}

// Simple in-memory limiter for login attempts: 10 per 15 minutes per IP.
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

export function login(req: Request, res: Response) {
  if (!authEnabled()) return res.json({ token: "" });

  const ip = req.ip ?? "unknown";
  const now = Date.now();
  const entry = attempts.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
    return res.status(429).json({ error: "Too many attempts. Try again later." });
  }

  const supplied = typeof req.body?.password === "string" ? req.body.password : "";
  if (!safeEqual(supplied, config().password!)) {
    const fresh = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + WINDOW_MS };
    fresh.count += 1;
    attempts.set(ip, fresh);
    return res.status(401).json({ error: "Incorrect password" });
  }

  attempts.delete(ip);
  res.json({ token: createToken() });
}
