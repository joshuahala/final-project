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
  verifyToken: (token: string) => Promise<string | null>;
  createUserClient: (token: string) => SupabaseClient;
}) {
  return async function requireUser(req: Request, res: Response, next: NextFunction) {
    const token = /^Bearer (.+)$/.exec(req.header("Authorization") ?? "")?.[1];
    const userId = token ? await deps.verifyToken(token).catch(() => null) : null;
    if (!token || !userId) return res.status(401).json({ error: "Please sign in" });
    req.userId = userId;
    req.db = deps.createUserClient(token);
    next();
  };
}
