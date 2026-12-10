import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAiQuota, DEFAULT_DAILY_LIMIT } from "./aiQuota.js";
import { createUserClient, supabase, verifyToken } from "./supabase.js";
import { parseDayText } from "./ai.js";
import { askQuestion } from "./ask.js";
import { weeklySummary } from "./weeklySummary.js";
import { acceptShare, createShare, deleteShare, listShares, shareWeek } from "./shares.js";
import { createRequireUser } from "./auth.js";
import {
  deleteSubscription,
  getPushKey,
  getReminder,
  postSubscription,
  putReminder,
  sendRemindersJob,
} from "./push.js";

const isProd = process.env.NODE_ENV === "production";
const aiDailyLimit = Number(process.env.AI_DAILY_LIMIT) || DEFAULT_DAILY_LIMIT;

const app = express();
app.set("trust proxy", 1); // behind the AWS load balancer, so req.ip is the real client
// In production the React app is served by this server (same origin), so CORS isn't needed.
if (!isProd) app.use(cors());
app.use(express.json());

// All API routes live under /api.
const api = express.Router();

// Public routes
api.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Everything below requires a signed-in user.
api.use(createRequireUser({ verifyToken, createUserClient }));

const CATEGORY_COLORS = [
  "purple", "blue", "orange", "gray", "yellow", "green",
  "teal", "indigo", "pink", "red", "slate",
] as const;

const categorySchema = z.object({
  description: z.string().trim().min(1, "Name is required").max(40, "Name is too long"),
  color: z.enum(CATEGORY_COLORS),
});

function validationMessage(error: z.ZodError): string {
  return error.issues.map((i) => i.message).join("; ");
}

// Postgres error codes: 23505 = unique violation, 23503 = foreign key violation
function isPgError(error: { code?: string }, code: string): boolean {
  return error.code === code;
}

api.get("/categories", async (req, res) => {
  const { data, error } = await req.db
    .from("category")
    .select("id, description, color")
    .order("id");
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

api.post("/categories", async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });

  const { data, error } = await req.db
    .from("category")
    .insert(parsed.data)
    .select("id, description, color")
    .single();
  if (error) {
    if (isPgError(error, "23505")) return res.status(409).json({ error: "A category with that name already exists" });
    return res.status(500).json({ error: error.message });
  }
  res.status(201).json(data);
});

api.put("/categories/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });

  const { data, error } = await req.db
    .from("category")
    .update(parsed.data)
    .eq("id", id)
    .select("id, description, color")
    .maybeSingle();
  if (error) {
    if (isPgError(error, "23505")) return res.status(409).json({ error: "A category with that name already exists" });
    return res.status(500).json({ error: error.message });
  }
  if (!data) return res.status(404).json({ error: "Category not found" });
  res.json(data);
});

api.delete("/categories/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const { error } = await req.db.from("category").delete().eq("id", id);
  if (error) {
    if (isPgError(error, "23503")) {
      return res.status(409).json({ error: "This category has events. Delete or move them first." });
    }
    return res.status(500).json({ error: error.message });
  }
  res.status(204).end();
});

type EventRow = {
  id: number;
  description: string;
  start_time: string;
  end_time: string;
  duration: number;
  category_id: number;
  source: string;
  client_id: string | null;
};

// Supabase returns at most 1000 rows per request, so read in pages until there are no more.
// (Without this, "every event" would silently cut off.)
async function readEvents(db: SupabaseClient, from?: string, to?: string) {
  const PAGE = 1000;
  const rows: EventRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let query = db
      .from("event")
      .select("id, description, start_time, end_time, duration, category_id, source, client_id")
      .order("start_time", { ascending: false })
      .order("id", { ascending: false }) // stable order between pages
      .range(offset, offset + PAGE - 1);

    if (from) query = query.gte("start_time", from);
    if (to) query = query.lt("start_time", to);

    const { data, error } = await query;
    if (error) return { error };
    rows.push(...(data as EventRow[]));
    if (data.length < PAGE) return { rows };
  }
}

// Optional filters: ?from=<ISO>&to=<ISO> on start_time
api.get("/events", async (req, res) => {
  const { from, to } = req.query;
  const result = await readEvents(req.db, typeof from === "string" ? from : undefined, typeof to === "string" ? to : undefined);
  if (result.error) return res.status(500).json({ error: result.error.message });
  res.json(result.rows);
});

// Everything the person has stored, as a file they can keep.
api.get("/account/export", async (req, res) => {
  const [categories, events, moods, goals] = await Promise.all([
    req.db.from("category").select("id, description, color").order("id"),
    readEvents(req.db),
    req.db.from("day_mood").select("day, mood").order("day"),
    req.db.from("goal").select(GOAL_COLUMNS).order("id"),
  ]);
  if (categories.error) return res.status(500).json({ error: categories.error.message });
  if (moods.error) return res.status(500).json({ error: moods.error.message });
  if (goals.error) return res.status(500).json({ error: goals.error.message });
  if (events.error) return res.status(500).json({ error: events.error.message });
  const names = new Map(categories.data.map((c) => [c.id, c.description]));
  res.json({
    exported_at: new Date().toISOString(),
    categories: categories.data.map(({ description, color }) => ({ description, color })),
    events: events.rows.map((e) => ({
      description: e.description,
      category: names.get(e.category_id) ?? null,
      start_time: e.start_time,
      end_time: e.end_time,
      duration_minutes: e.duration,
      source: e.source,
    })),
    moods: moods.data,
    goals: goals.data.map(({ category_id, kind, period, minutes, days, start_date }) => ({
      category: names.get(category_id) ?? null,
      kind,
      period,
      minutes,
      weekdays: days,
      start_date,
    })),
  });
});

// Permanently deletes the account. The database removes the person's events and categories with it.
api.delete("/account", async (req, res) => {
  const { error } = await supabase.auth.admin.deleteUser(req.userId);
  if (error) return res.status(500).json({ error: "Couldn't delete the account. Try again." });
  res.status(204).end();
});

// Times must be ISO strings with an offset, e.g. 2026-11-23T20:00:00-07:00
const newEventSchema = z
  .object({
    description: z.string().trim().min(1),
    start_time: z.string().datetime({ offset: true }),
    end_time: z.string().datetime({ offset: true }),
    category_id: z.number().int().positive(),
    // Chosen by the client when it creates an event, so a retried create (e.g. after a
    // lost response while offline) returns the existing row instead of adding a duplicate.
    client_id: z.string().uuid().optional(),
  })
  .refine((e) => new Date(e.end_time) > new Date(e.start_time), {
    message: "end_time must be after start_time",
    path: ["end_time"],
  });

function withDuration(e: z.infer<typeof newEventSchema>) {
  const duration = Math.round(
    (new Date(e.end_time).getTime() - new Date(e.start_time).getTime()) / 60000
  );
  return { ...e, duration };
}

api.post("/events", async (req, res) => {
  const parsed = newEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: validationMessage(parsed.error) });
  }

  // With a client_id this is "create, or update the event that already has this client_id".
  // A retry (e.g. the first response was lost) therefore never duplicates, and an edit made
  // between the attempts is not thrown away: the latest values win.
  const row = withDuration(parsed.data);
  const { data, error } = parsed.data.client_id
    ? await req.db.from("event").upsert(row, { onConflict: "user_id,client_id" }).select().single()
    : await req.db.from("event").insert(row).select().single();
  if (error) {
    // A client error, not a server one, so a queued offline change is flagged instead of retried forever.
    if (isPgError(error, "23503")) return res.status(400).json({ error: "That category no longer exists" });
    return res.status(500).json({ error: error.message });
  }
  res.status(201).json(data);
});

// AI logging: step 1 turns text into proposed events (nothing is saved),
// step 2 saves the ones the user approved, tagged source = 'ai'.
// Both cost money per request, so they share one daily limit per person.
const aiQuota = createAiQuota(
  async (userId) => {
    const { data, error } = await supabase.rpc("ai_use", { uid: userId, max_per_day: aiDailyLimit });
    if (error) throw error;
    return data === true;
  },
  aiDailyLimit,
);
api.post("/ai/parse", aiQuota, parseDayText);
// AI querying: the model writes read-only SQL to answer a question about the data.
api.post("/ai/ask", aiQuota, askQuestion);
// A short written summary of one week's numbers for the weekly report.
api.post("/ai/weekly-summary", aiQuota, weeklySummary);

api.post("/ai/events", async (req, res) => {
  const parsed = z.object({ events: z.array(newEventSchema).min(1).max(50) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });

  const rows = parsed.data.events.map((e) => ({ ...withDuration(e), source: "ai" }));
  const { data, error } = await req.db.from("event").insert(rows).select();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

api.put("/events/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const parsed = newEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: validationMessage(parsed.error) });
  }

  // client_id is fixed when the event is created; an update never changes it.
  const { client_id: _ignored, ...fields } = parsed.data;
  const { data, error } = await req.db
    .from("event")
    .update(withDuration(fields))
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) {
    if (isPgError(error, "23503")) return res.status(400).json({ error: "That category no longer exists" });
    return res.status(500).json({ error: error.message });
  }
  if (!data) return res.status(404).json({ error: "Event not found" });
  res.json(data);
});

// Merging duplicate names: every event of the person whose description is one of `from` gets the
// description `to`. Only their own rows can match (row level security), and categories are kept.
api.post("/events/rename", async (req, res) => {
  const parsed = z
    .object({
      from: z.array(z.string().trim().min(1).max(500)).min(1).max(50),
      to: z.string().trim().min(1).max(500),
      // Optional: also put the merged events (including ones already named `to`) in this category.
      category_id: z.number().int().positive().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });

  const { to, category_id } = parsed.data;
  const from = parsed.data.from.filter((name) => name !== to);
  if (from.length === 0 && category_id === undefined) return res.json({ renamed: 0 });
  const { error, count } = await req.db
    .from("event")
    .update(category_id === undefined ? { description: to } : { description: to, category_id }, { count: "exact" })
    .in("description", category_id === undefined ? from : [...from, to]);
  if (error) {
    if (isPgError(error, "23503")) return res.status(400).json({ error: "That category no longer exists" });
    return res.status(500).json({ error: error.message });
  }
  res.json({ renamed: count ?? 0 });
});

// Pairs of names the person said are NOT the same event, so they stop being suggested for merging.
// Stored lower case and in a fixed order, so (a, b) and (b, a) are the same pair.
api.get("/events/ignored-pairs", async (req, res) => {
  const { data, error } = await req.db.from("ignored_name_pair").select("name_a, name_b");
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

api.post("/events/ignored-pairs", async (req, res) => {
  const name = z.string().trim().min(1).max(500);
  const parsed = z.object({ pairs: z.array(z.object({ a: name, b: name })).min(1).max(50) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });

  const rows = parsed.data.pairs
    .map(({ a, b }) => [a.toLowerCase(), b.toLowerCase()].sort())
    .filter(([a, b]) => a !== b)
    .map(([name_a, name_b]) => ({ user_id: req.userId, name_a, name_b }));
  if (rows.length === 0) return res.status(204).end();
  const { error } = await req.db
    .from("ignored_name_pair")
    .upsert(rows, { onConflict: "user_id,name_a,name_b", ignoreDuplicates: true });
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

// Removes the event created with this client_id. Used when an event is deleted on a device
// before it learned whether the create reached the server. Succeeds whether or not it exists.
api.delete("/events/by-client/:clientId", async (req, res) => {
  const clientId = z.string().uuid().safeParse(req.params.clientId);
  if (!clientId.success) return res.status(400).json({ error: "Invalid id" });

  const { error } = await req.db.from("event").delete().eq("client_id", clientId.data);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

api.delete("/events/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const { error } = await req.db.from("event").delete().eq("id", id);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

// Daily mood: one value (1-5) per local day.
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");

api.get("/moods", async (req, res) => {
  const range = z.object({ from: daySchema, to: daySchema }).safeParse(req.query);
  if (!range.success) return res.status(400).json({ error: validationMessage(range.error) });
  const { data, error } = await req.db
    .from("day_mood")
    .select("day, mood")
    .gte("day", range.data.from)
    .lte("day", range.data.to)
    .order("day");
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

api.put("/moods/:day", async (req, res) => {
  const day = daySchema.safeParse(req.params.day);
  const body = z.object({ mood: z.number().int().min(1).max(5) }).safeParse(req.body);
  if (!day.success) return res.status(400).json({ error: validationMessage(day.error) });
  if (!body.success) return res.status(400).json({ error: validationMessage(body.error) });
  const { data, error } = await req.db
    .from("day_mood")
    .upsert({ day: day.data, mood: body.data.mood }, { onConflict: "user_id,day" })
    .select("day, mood")
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

api.delete("/moods/:day", async (req, res) => {
  const day = daySchema.safeParse(req.params.day);
  if (!day.success) return res.status(400).json({ error: validationMessage(day.error) });
  const { error } = await req.db.from("day_mood").delete().eq("day", day.data);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

// Goals: at most one per category. "at least" or "at most" an amount of time per day or week,
// on chosen weekdays (0 = Sunday ... 6 = Saturday).
const GOAL_COLUMNS = "id, category_id, kind, period, minutes, days, start_date";

const goalFields = z.object({
  kind: z.enum(["at_least", "at_most"]),
  period: z.enum(["day", "week"]),
  minutes: z.number().int().min(1).max(10080),
  days: z
    .array(z.number().int().min(0).max(6))
    .min(1, "Pick at least one day")
    .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
});
const fitsPeriod = (g: { period: string; minutes: number }) => g.period !== "day" || g.minutes <= 1440;
const periodMessage = { message: "A daily goal can't be more than 24 hours", path: ["minutes"] };

const newGoalSchema = goalFields
  .extend({ category_id: z.number().int().positive(), start_date: daySchema.optional() })
  .refine(fitsPeriod, periodMessage);
const goalUpdateSchema = goalFields.refine(fitsPeriod, periodMessage);

api.get("/goals", async (req, res) => {
  const { data, error } = await req.db.from("goal").select(GOAL_COLUMNS).order("id");
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

api.post("/goals", async (req, res) => {
  const parsed = newGoalSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });
  const { data, error } = await req.db.from("goal").insert(parsed.data).select(GOAL_COLUMNS).single();
  if (error) {
    if (isPgError(error, "23505")) return res.status(409).json({ error: "That category already has a goal" });
    if (isPgError(error, "23503")) return res.status(400).json({ error: "That category no longer exists" });
    return res.status(500).json({ error: error.message });
  }
  res.status(201).json(data);
});

// The category and start date are fixed when the goal is created.
api.put("/goals/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });
  const parsed = goalUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: validationMessage(parsed.error) });
  const { data, error } = await req.db.from("goal").update(parsed.data).eq("id", id).select(GOAL_COLUMNS).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "Goal not found" });
  res.json(data);
});

api.delete("/goals/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });
  const { error } = await req.db.from("goal").delete().eq("id", id);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

// Friends: share a weekly digest by email (the other person must accept).
api.get("/shares", listShares);
api.post("/shares", createShare);
api.post("/shares/:id/accept", acceptShare);
api.delete("/shares/:id", deleteShare);
api.get("/shares/:id/week", shareWeek);

// Evening reminders (web push): settings, and this device's push subscription.
api.get("/push/key", getPushKey);
api.get("/reminder", getReminder);
api.put("/reminder", putReminder);
api.post("/push/subscription", postSubscription);
api.delete("/push/subscription", deleteSubscription);

api.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use("/api", api);

// Hourly job that sends the reminders that are due (see push.ts). Not under /api: the schedule
// reaches it through Lambda Web Adapter's pass-through path (AWS_LWA_PASS_THROUGH_PATH).
app.post("/internal/send-reminders", sendRemindersJob);

// Serve the built React app (client/dist) when it exists, with SPA fallback to index.html.
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  // Hashed files under /assets never change, so they can be cached forever. Everything else
  // (index.html, the service worker, the manifest, icons) must be re-checked, or an old service
  // worker could keep serving an old app.
  app.use(
    express.static(clientDist, {
      setHeaders(res, filePath) {
        const hashed = filePath.startsWith(path.join(clientDist, "assets") + path.sep);
        res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    // A request for a file that does not exist (e.g. an old /assets/x.js) must 404, not get
    // index.html: the browser would try to run HTML as JavaScript.
    if (path.extname(req.path)) return res.status(404).send("Not found");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
