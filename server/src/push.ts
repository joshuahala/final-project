import crypto from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import * as webpushModule from "web-push";
import { supabase } from "./supabase.js";
import { isValidTimeZone, runReminders, type ReminderDeps } from "./reminders.js";

// web-push is a CommonJS package. Depending on how the server is run (compiled, or through tsx in
// development), its functions are either on the default export or on the module itself.
const webpush: typeof webpushModule =
  (webpushModule as unknown as { default?: typeof webpushModule }).default ?? webpushModule;

// VAPID keys identify this server to the browsers' push services. Generate a pair with
// `npx web-push generate-vapid-keys`; the public half is also sent to the browser.
const publicKey = process.env.VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
export const pushEnabled = Boolean(publicKey && privateKey);
if (pushEnabled) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@timefulness.click", publicKey!, privateKey!);
}

/** Public key the browser needs to subscribe. 404 when push isn't configured. */
export function getPushKey(_req: Request, res: Response) {
  if (!pushEnabled) return res.status(404).json({ error: "Reminders aren't set up on this server" });
  res.json({ key: publicKey });
}

const settingSchema = z.object({
  enabled: z.boolean(),
  hour: z.number().int().min(0).max(23),
  time_zone: z.string().refine(isValidTimeZone, "Unknown time zone"),
  skip_if_logged: z.boolean(),
  morning_enabled: z.boolean(),
  morning_hour: z.number().int().min(0).max(23),
  weekly_enabled: z.boolean(),
  weekly_hour: z.number().int().min(0).max(23),
});

const SETTING_COLUMNS = "enabled, hour, time_zone, skip_if_logged, morning_enabled, morning_hour, weekly_enabled, weekly_hour";
const DEFAULT_SETTING = {
  enabled: false,
  hour: 20,
  time_zone: "UTC",
  skip_if_logged: true,
  morning_enabled: false,
  morning_hour: 8,
  weekly_enabled: false,
  weekly_hour: 18,
};

export async function getReminder(req: Request, res: Response) {
  const { data, error } = await req.db.from("reminder").select(SETTING_COLUMNS).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data ?? DEFAULT_SETTING);
}

export async function putReminder(req: Request, res: Response) {
  const parsed = settingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { data, error } = await req.db
    .from("reminder")
    .upsert({ user_id: req.userId, ...parsed.data }, { onConflict: "user_id" })
    .select(SETTING_COLUMNS)
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
}

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(500) }),
});

export async function postSubscription(req: Request, res: Response) {
  const parsed = subscriptionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid subscription" });
  const { endpoint, keys } = parsed.data;
  // Uses the server's key, not the person's: if someone else was signed in on this browser before,
  // their row has the same endpoint and row level security would not let this person take it over.
  const { error } = await supabase
    .from("push_subscription")
    .upsert({ user_id: req.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "endpoint" });
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
}

export async function deleteSubscription(req: Request, res: Response) {
  const endpoint = z.string().url().safeParse(req.body?.endpoint);
  if (!endpoint.success) return res.status(400).json({ error: "Invalid endpoint" });
  const { error } = await req.db.from("push_subscription").delete().eq("endpoint", endpoint.data);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
}

/** Real dependencies for runReminders: Supabase with the server's key, and web-push. */
const realDeps: ReminderDeps = {
  now: () => new Date(),
  async listEnabled() {
    const { data, error } = await supabase
      .from("reminder")
      .select("user_id, enabled, hour, time_zone, skip_if_logged, last_sent_on, morning_enabled, morning_hour, morning_last_sent_on, weekly_enabled, weekly_hour, weekly_last_sent_on")
      .or("enabled.eq.true,morning_enabled.eq.true,weekly_enabled.eq.true");
    if (error) throw error;
    return data;
  },
  async hasEventSince(userId, since) {
    const { count, error } = await supabase
      .from("event")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("start_time", since.toISOString());
    if (error) throw error;
    return (count ?? 0) > 0;
  },
  async subscriptionsFor(userId) {
    const { data, error } = await supabase
      .from("push_subscription")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", userId);
    if (error) throw error;
    return data;
  },
  async send(sub, payload) {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      TTL: 60 * 60, // a reminder that arrives an hour late is no use
    });
  },
  async deleteSubscription(id) {
    await supabase.from("push_subscription").delete().eq("id", id);
  },
  async markSent(userId, localDate, kind) {
    const column = { morning: "morning_last_sent_on", weekly: "weekly_last_sent_on", evening: "last_sent_on" }[kind];
    const { error } = await supabase.from("reminder").update({ [column]: localDate }).eq("user_id", userId);
    if (error) throw error;
  },
};

/**
 * Called once an hour by an EventBridge schedule. Lambda Web Adapter forwards that non-HTTP event
 * as a POST whose body is the schedule's input, so the shared secret travels in the body.
 */
export async function sendRemindersJob(req: Request, res: Response) {
  const expected = process.env.REMINDER_JOB_SECRET;
  if (!pushEnabled || !expected) return res.status(404).end();
  const given = typeof req.body?.secret === "string" ? req.body.secret : "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).end();
  try {
    res.json(await runReminders(realDeps));
  } catch (e) {
    console.error("Reminder job failed", e);
    res.status(500).json({ error: "Reminder job failed" });
  }
}
