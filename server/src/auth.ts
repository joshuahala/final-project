import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

// Shared-password auth for a single-user app.
// - APP_PASSWORD: the password. If unset (local development only), auth is disabled.
// - SESSION_SECRET: random string used to sign login tokens. Required when auth is on.

const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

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

function createToken(): string {
  const expires = String(Date.now() + TOKEN_LIFETIME_MS);
  return `${expires}.${sign(expires)}`;
}

function verifyToken(token: string): boolean {
  const [expires, signature] = token.split(".");
  if (!expires || !signature) return false;
  if (!(Number(expires) > Date.now())) return false;
  return safeEqual(signature, sign(expires));
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!authEnabled()) return next();
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token && verifyToken(token)) return next();
  res.status(401).json({ error: "Not signed in" });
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
