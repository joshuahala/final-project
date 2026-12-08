import type { NextFunction, Request, Response } from "express";

export const DEFAULT_DAILY_LIMIT = 50;

/**
 * Limits how many AI requests (asking a question or logging a day) one person can make per day,
 * so a single account can't run up the OpenAI bill. `use` counts one request and says whether it
 * was allowed.
 */
export function createAiQuota(use: (userId: string) => Promise<boolean>, limit: number) {
  return async function aiQuota(req: Request, res: Response, next: NextFunction) {
    let allowed: boolean;
    try {
      allowed = await use(req.userId);
    } catch (e) {
      // Fail closed: if we can't count, we can't promise the limit.
      console.error("Could not check the AI usage limit", e);
      return res.status(503).json({ error: "Couldn't check your AI usage. Try again shortly." });
    }
    if (!allowed) {
      return res.status(429).json({ error: `You've used your ${limit} AI requests for today. The count resets at midnight UTC.` });
    }
    next();
  };
}
