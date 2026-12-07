import dotenv from "dotenv";
import ws from "ws";
import { createClient } from "@supabase/supabase-js";

// The .env file lives in the project root (one level above server/).
dotenv.config({ path: "../.env" });

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Check your .env file.`);
  }
  return value;
}

const url = requireEnv("SUPABASE_URL");
const publishableKey = requireEnv("SUPABASE_PUBLISHABLE_KEY");

// Node < 22 has no built-in WebSocket. We don't use realtime, but the client still needs one.
const options = { auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: ws as any } };

// Server-side only. The secret key bypasses RLS, so it must never reach the browser, and it is
// only for work that is not on behalf of one user (e.g. the AI query function).
export const supabase = createClient(url, requireEnv("SUPABASE_SECRET_KEY"), options);

/** Verifies login tokens. Only checks the signature, so it never calls Supabase. */
export const verifyToken = async (token: string): Promise<string | null> => {
  const { data, error } = await supabase.auth.getClaims(token);
  return error || !data?.claims.sub ? null : data.claims.sub;
};

/** A client that acts as the signed-in user: row level security applies to everything it does. */
export const createUserClient = (token: string) =>
  createClient(url, publishableKey, {
    ...options,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
