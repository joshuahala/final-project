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

// Server-side only. The secret key bypasses RLS, so it must never reach the browser.
export const supabase = createClient(
  requireEnv("SUPABASE_URL"),
  requireEnv("SUPABASE_SECRET_KEY"),
  {
    auth: { persistSession: false },
    // Node < 22 has no built-in WebSocket. We don't use realtime, but the client still needs one.
    realtime: { transport: ws as any },
  }
);
