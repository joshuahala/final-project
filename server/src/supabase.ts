import dotenv from "dotenv";
import ws from "ws";
import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";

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

/**
 * Checks a login token and returns the user's id, or null if the token is not valid. Normally this
 * only checks the signature; it fetches Supabase's public keys when it has none. If that fails it
 * throws, because "could not check" must not look like "not signed in".
 */
export const verifyToken = async (token: string): Promise<string | null> => {
  // The library returns errors for most bad tokens but throws on some malformed ones.
  const result = await supabase.auth.getClaims(token).catch(() => null);
  if (!result) return null;
  const { data, error } = result;
  if (error) {
    if (isAuthRetryableFetchError(error)) throw error;
    return null;
  }
  return data?.claims.sub ?? null;
};

/** A client that acts as the signed-in user: row level security applies to everything it does. */
export const createUserClient = (token: string) =>
  createClient(url, publishableKey, {
    ...options,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
