import express from "express";
import cors from "cors";
import { z } from "zod";
import { supabase } from "./supabase.js";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/categories", async (_req, res) => {
  const { data, error } = await supabase
    .from("category")
    .select("id, description")
    .order("id");
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Optional filters: ?from=<ISO>&to=<ISO> on start_time
app.get("/events", async (req, res) => {
  let query = supabase
    .from("event")
    .select("id, description, start_time, end_time, duration, category_id")
    .order("start_time", { ascending: false });

  if (typeof req.query.from === "string") query = query.gte("start_time", req.query.from);
  if (typeof req.query.to === "string") query = query.lt("start_time", req.query.to);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Times must be ISO strings with an offset, e.g. 2026-11-23T20:00:00-07:00
const newEventSchema = z
  .object({
    description: z.string().trim().min(1),
    start_time: z.string().datetime({ offset: true }),
    end_time: z.string().datetime({ offset: true }),
    category_id: z.number().int().positive(),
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

function validationMessage(error: z.ZodError): string {
  return error.issues.map((i) => i.message).join("; ");
}

app.post("/events", async (req, res) => {
  const parsed = newEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: validationMessage(parsed.error) });
  }

  const { data, error } = await supabase
    .from("event")
    .insert(withDuration(parsed.data))
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.put("/events/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const parsed = newEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: validationMessage(parsed.error) });
  }

  const { data, error } = await supabase
    .from("event")
    .update(withDuration(parsed.data))
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "Event not found" });
  res.json(data);
});

app.delete("/events/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid id" });

  const { error } = await supabase.from("event").delete().eq("id", id);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
