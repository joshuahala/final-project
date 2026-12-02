import type { Request, Response } from "express";
import { z } from "zod";
import { supabase } from "./supabase.js";

const requestSchema = z.object({
  text: z.string().trim().min(1, "Write something first").max(5000, "That's too long (5000 characters max)"),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // the user's local date
  time: z.string().regex(/^\d{2}:\d{2}$/), // the user's local time now
  timezone: z.string().max(60),
});

// What we expect back from the model (also enforced by OpenAI structured outputs).
const proposalSchema = z.object({
  description: z.string().trim().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  category_id: z.number().int(),
});
const modelOutputSchema = z.object({
  events: z.array(proposalSchema),
  notes: z.string(),
});

function systemPrompt(opts: {
  today: string;
  time: string;
  timezone: string;
  categories: { id: number; description: string }[];
  names: string[];
}): string {
  const weekday = new Date(`${opts.today}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  return `You turn a person's free-text description of what they did into time-tracking events.

Current local date: ${opts.today} (${weekday}). Current local time: ${opts.time}. Timezone: ${opts.timezone}.

Categories (you MUST use one of these ids, never invent one):
${opts.categories.map((c) => `- ${c.id}: ${c.description}`).join("\n")}

Existing event names (reuse the exact name when the activity is the same thing, so reports group correctly):
${opts.names.length ? opts.names.map((n) => `- ${n}`).join("\n") : "(none yet)"}

Rules:
- The text may describe a whole day, one task, or several days. Resolve words like "today", "yesterday", "Monday" using the current date. Default to today when no day is mentioned.
- Use the times the person gives. If they give only durations, or no times, choose realistic times in order, starting from a sensible hour, with no overlaps on the same day.
- Never schedule an event in the future relative to the current time.
- Every event must start and end on the same date (end after start). Split anything that crosses midnight.
- Use 24-hour HH:mm times. Dates are YYYY-MM-DD.
- Keep descriptions short (2-5 words, e.g. "Study algorithms"), capitalized like the existing names.
- Pick the single best category. Do not make up activities that were not mentioned.
- In "notes", briefly say what you had to guess (times, days, categories) so the person can check it. Use an empty string if nothing was guessed.`;
}

export async function parseDayText(req: Request, res: Response) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "AI logging isn't set up (missing OPENAI_API_KEY on the server)." });

  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { text, today, time, timezone } = parsed.data;

  const [cats, names] = await Promise.all([
    supabase.from("category").select("id, description").order("id"),
    supabase.from("event").select("description").order("start_time", { ascending: false }).limit(500),
  ]);
  if (cats.error) return res.status(500).json({ error: cats.error.message });
  const categories = cats.data ?? [];
  if (categories.length === 0) return res.status(400).json({ error: "Create a category first." });
  const uniqueNames = [...new Set((names.data ?? []).map((e) => e.description.trim()))].slice(0, 150);

  // Structured outputs: the model must return JSON in exactly this shape,
  // and category_id can only be one of the existing ids.
  const jsonSchema = {
    name: "events",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["events", "notes"],
      properties: {
        notes: { type: "string" },
        events: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["description", "date", "start", "end", "category_id"],
            properties: {
              description: { type: "string" },
              date: { type: "string" },
              start: { type: "string" },
              end: { type: "string" },
              category_id: { type: "integer", enum: categories.map((c) => c.id) },
            },
          },
        },
      },
    },
  };

  let content: string | undefined;
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt({ today, time, timezone, categories, names: uniqueNames }) },
          { role: "user", content: text },
        ],
        response_format: { type: "json_schema", json_schema: jsonSchema },
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      console.error("OpenAI error", response.status, body);
      return res.status(502).json({ error: `The AI service returned an error (${response.status}).` });
    }
    const json = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    content = json.choices?.[0]?.message?.content;
  } catch (e) {
    console.error("OpenAI request failed", e);
    return res.status(502).json({ error: "Couldn't reach the AI service." });
  }

  let output: z.infer<typeof modelOutputSchema>;
  try {
    output = modelOutputSchema.parse(JSON.parse(content ?? ""));
  } catch {
    return res.status(502).json({ error: "The AI gave an answer I couldn't read. Try again." });
  }

  // Drop anything unusable; the user still reviews what's left before it's saved.
  const validIds = new Set(categories.map((c) => c.id));
  const events = output.events.filter((e) => validIds.has(e.category_id) && e.end > e.start);
  const dropped = output.events.length - events.length;
  const notes = [output.notes, dropped ? `${dropped} suggested event(s) were invalid and skipped.` : ""]
    .filter(Boolean)
    .join(" ");

  res.json({ events, notes });
}
