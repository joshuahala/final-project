import type { Request, Response } from "express";
import { z } from "zod";
import { goalProgress, type GoalRow } from "./goalProgress.js";
import { supabase } from "./supabase.js";

// Friends: an owner shares a weekly digest with someone by email, and the person must accept.
// The table is only reachable through the service role, so every check is made here:
//   * only the owner can invite, only the invited email can accept,
//   * either side can remove a share (revoke / decline / stop seeing it),
//   * a digest is only returned for an accepted share, and it holds no event names.

const MAX_OUTGOING = 25;

type ShareRow = {
  id: number;
  owner_id: string;
  viewer_email: string;
  viewer_id: string | null;
  status: "pending" | "accepted";
};

const COLUMNS = "id, owner_id, viewer_email, viewer_id, status";

/** The signed-in person's email, only if it has been confirmed (it is how invites find them). */
async function myEmail(userId: string): Promise<string | null> {
  const { data } = await supabase.auth.admin.getUserById(userId);
  const user = data?.user;
  return user?.email && user.email_confirmed_at ? user.email.toLowerCase() : null;
}

async function emailOf(userId: string): Promise<string> {
  const { data } = await supabase.auth.admin.getUserById(userId);
  return data?.user?.email ?? "Unknown";
}

function fail(res: Response, message: string, status = 500) {
  return res.status(status).json({ error: message });
}

export async function listShares(req: Request, res: Response) {
  const email = await myEmail(req.userId);
  const [out, inc] = await Promise.all([
    supabase.from("share").select(COLUMNS).eq("owner_id", req.userId).order("id"),
    email
      ? supabase.from("share").select(COLUMNS).or(`viewer_id.eq.${req.userId},viewer_email.eq.${JSON.stringify(email)}`).order("id")
      : supabase.from("share").select(COLUMNS).eq("viewer_id", req.userId).order("id"),
  ]);
  if (out.error) return fail(res, out.error.message);
  if (inc.error) return fail(res, inc.error.message);

  const incoming = await Promise.all(
    (inc.data as ShareRow[]).map(async (s) => ({ id: s.id, email: await emailOf(s.owner_id), status: s.status })),
  );
  res.json({
    outgoing: (out.data as ShareRow[]).map((s) => ({ id: s.id, email: s.viewer_email, status: s.status })),
    incoming,
  });
}

export async function createShare(req: Request, res: Response) {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).safeParse(req.body);
  if (!parsed.success) return fail(res, "Enter a valid email address", 400);
  const { email } = parsed.data;

  if (email === (await myEmail(req.userId))) return fail(res, "That's your own email", 400);

  const { count, error: countError } = await supabase
    .from("share")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", req.userId);
  if (countError) return fail(res, countError.message);
  if ((count ?? 0) >= MAX_OUTGOING) return fail(res, `You can share with up to ${MAX_OUTGOING} people`, 400);

  // The same answer whether or not the email has an account, so this can't be used to find out
  // who uses the app. Inviting someone twice changes nothing.
  const { error } = await supabase
    .from("share")
    .upsert({ owner_id: req.userId, viewer_email: email }, { onConflict: "owner_id,viewer_email", ignoreDuplicates: true });
  if (error) return fail(res, error.message);
  res.status(204).end();
}

async function findShare(id: number) {
  const { data, error } = await supabase.from("share").select(COLUMNS).eq("id", id).maybeSingle();
  return { share: data as ShareRow | null, error };
}

export async function acceptShare(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, "Invalid id", 400);
  const email = await myEmail(req.userId);
  const { share, error } = await findShare(id);
  if (error) return fail(res, error.message);
  if (!share || !email || share.viewer_email !== email) return fail(res, "Invitation not found", 404);

  const { error: updateError } = await supabase
    .from("share")
    .update({ viewer_id: req.userId, status: "accepted" })
    .eq("id", id);
  if (updateError) return fail(res, updateError.message);
  res.status(204).end();
}

/** Revoke (owner), or decline / stop seeing (the viewer). */
export async function deleteShare(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, "Invalid id", 400);
  const { share, error } = await findShare(id);
  if (error) return fail(res, error.message);
  const email = share && share.owner_id !== req.userId ? await myEmail(req.userId) : null;
  const mine = share && (share.owner_id === req.userId || share.viewer_id === req.userId || (email && share.viewer_email === email));
  if (!share || !mine) return fail(res, "Not found", 404);

  const { error: deleteError } = await supabase.from("share").delete().eq("id", id);
  if (deleteError) return fail(res, deleteError.message);
  res.status(204).end();
}

const validZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const weekQuery = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  week: dayKey, // the Monday of the week being viewed
  today: dayKey, // the viewer's local date
  tz: z.string().min(1).max(64).refine(validZone, "Unknown time zone"),
});

/**
 * One friend's digest for the range the viewer asks for (two weeks: the week and the one before it):
 * minutes per category per day, their categories, and how their goals are going (a fill amount and
 * met / not met, never the amounts). No event names, moods or times.
 */
export async function shareWeek(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, "Invalid id", 400);
  const q = weekQuery.safeParse(req.query);
  if (!q.success) return fail(res, q.error.issues.map((i) => i.message).join("; "), 400);
  const { from, to, tz, week, today } = q.data;
  const span = new Date(to).getTime() - new Date(from).getTime();
  if (span <= 0 || span > 15 * 24 * 3600 * 1000) return fail(res, "Invalid range", 400);

  const { share, error } = await findShare(id);
  if (error) return fail(res, error.message);
  if (!share || share.status !== "accepted" || share.viewer_id !== req.userId) return fail(res, "Not found", 404);

  const owner = share.owner_id;
  const [minutes, categories, goals, ownerEmail] = await Promise.all([
    supabase.rpc("share_week", { owner, from_ts: from, to_ts: to, tz }),
    supabase.from("category").select("id, description, color").eq("user_id", owner).order("id"),
    supabase.from("goal").select("id, category_id, kind, period, minutes, days, start_date").eq("user_id", owner).order("id"),
    emailOf(owner),
  ]);
  for (const r of [minutes, categories, goals]) if (r.error) return fail(res, r.error.message);

  const rows = minutes.data as { category_id: number; day: string; minutes: number }[];
  const byCategory = (categoryId: number) => {
    const map = new Map<string, number>();
    for (const r of rows) if (r.category_id === categoryId) map.set(r.day, (map.get(r.day) ?? 0) + r.minutes);
    return map;
  };
  res.json({
    email: ownerEmail,
    minutes: rows,
    categories: categories.data,
    goals: goalProgress(goals.data as GoalRow[], byCategory, week, today),
  });
}
