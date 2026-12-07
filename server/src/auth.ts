import type { NextFunction, Request, Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";

// Every request after login carries the user's Supabase access token. We verify it, and give the
// route a database client that acts as that user, so the database itself keeps users apart.

declare global {
  namespace Express {
    interface Request {
      userId: string;
      /** Acts as the signed-in user: row level security limits it to their own rows. */
      db: SupabaseClient;
    }
  }
}

export function createRequireUser(deps: {
  /** The user's id, null for an invalid token. Throws if the token could not be checked. */
  verifyToken: (token: string) => Promise<string | null>;
  createUserClient: (token: string) => SupabaseClient;
}) {
  return async function requireUser(req: Request, res: Response, next: NextFunction) {
    const token = /^Bearer (.+)$/.exec(req.header("Authorization") ?? "")?.[1];
    let userId: string | null = null;
    try {
      userId = token ? await deps.verifyToken(token) : null;
    } catch (e) {
      // Not the user's fault, so don't sign them out: the app retries on 503.
      console.error("Could not verify login token", e);
      return res.status(503).json({ error: "Sign-in service unavailable. Try again shortly." });
    }
    if (!token || !userId) return res.status(401).json({ error: "Please sign in" });
    req.userId = userId;
    req.db = deps.createUserClient(token);
    next();
  };
}
