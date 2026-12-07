import type { Request, Response } from "express";
import { z } from "zod";
import { runAiQuery } from "./aiDb.js";

const requestSchema = z.object({
  question: z.string().trim().min(1, "Ask something first").max(1000, "That's too long (1000 characters max)"),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // the user's local date
  timezone: z.string().max(60),
});

const MAX_STEPS = 6; // model <-> database round trips before we give up
const MAX_TOOL_CHARS = 8000; // how much of a query result we show the model

type QueryLog = { sql: string; rows?: number; error?: string };

function systemPrompt(opts: { today: string; timezone: string; categories: { id: number; description: string }[] }) {
  const weekday = new Date(`${opts.today}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  return `You answer questions about a person's time-tracking data by writing PostgreSQL queries.

Current local date: ${opts.today} (${weekday}). The person's timezone: ${opts.timezone}.

Schema (PostgreSQL, schema "public"; you can only read these two tables):
  category(id bigint, description text, color text)
  event(id bigint, description text, start_time timestamptz, end_time timestamptz,
        duration integer /* minutes */, category_id bigint -> category.id, source text)

Categories: ${opts.categories.map((c) => `${c.id}=${c.description}`).join(", ") || "(none)"}

How to work:
- Use the run_sql tool. Send ONE read-only SELECT (or WITH ... SELECT) statement, no semicolons. At most 200 rows come back, so aggregate in SQL instead of listing rows.
- Do all arithmetic in SQL (SUM, AVG, COUNT). Never add up numbers yourself.
- Timestamps are timestamptz. To get local dates or clock times, convert first, e.g. (start_time AT TIME ZONE '${opts.timezone}')::date or ::time. Use the person's timezone for "last month", "this week", weekdays, and time of day.
- Event names are free text and vary in spelling and case ("Study", "study algorithms"). Before filtering on a name, look at what exists, for example SELECT description, COUNT(*), SUM(duration) FROM event WHERE description ILIKE '%game%' GROUP BY 1. Match case-insensitively and include all names that clearly mean the same thing. Category can also help (join category).
- Averaging clock times that can fall around midnight (like bedtime) needs care: shift times after midnight (e.g. before 12:00) by +24h, or average with epoch seconds, then convert back.
- If a query errors, read the error and fix it. If the data cannot answer the question (for example no sleep events when asked about bedtime), say so and offer the closest thing you can measure.
- Durations are minutes; present them as hours and minutes ("12h 30m") for people.

Answer in a few short sentences of plain text, without tables or markdown headings. State any assumptions you made (which event names you counted, the date range you used).`;
}

const tools = [
  {
    type: "function",
    function: {
      name: "run_sql",
      description: "Run one read-only SELECT query against the time-tracking database. Returns up to 200 rows as JSON.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "A single SELECT statement without a trailing semicolon." } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
];

/** Cheap first check. The database enforces the real limits (a copy of this user's rows, SELECT-only, timeout). */
function checkQuery(sql: string): string | null {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  if (!/^(select|with)\b/i.test(trimmed)) return "Only SELECT queries are allowed.";
  if (trimmed.includes(";")) return "Send exactly one statement, with no semicolons.";
  return null;
}

async function runQuery(userId: string, sql: string): Promise<{ rows?: unknown[]; error?: string }> {
  const problem = checkQuery(sql);
  if (problem) return { error: problem };
  try {
    return { rows: await runAiQuery(userId, sql.trim().replace(/;+\s*$/, "")) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Query failed." };
  }
}

type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

export async function askQuestion(req: Request, res: Response) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "AI isn't set up (missing OPENAI_API_KEY on the server)." });

  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { question, today, timezone } = parsed.data;

  const cats = await req.db.from("category").select("id, description").order("id");
  if (cats.error) return res.status(500).json({ error: cats.error.message });

  const messages: Message[] = [
    { role: "system", content: systemPrompt({ today, timezone, categories: cats.data ?? [] }) },
    { role: "user", content: question },
  ];
  const queries: QueryLog[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    let message: Message | undefined;
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: process.env.OPENAI_ASK_MODEL ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini",
          temperature: 0.2,
          messages,
          tools,
        }),
      });
      if (!response.ok) {
        console.error("OpenAI error", response.status, await response.text());
        return res.status(502).json({ error: `The AI service returned an error (${response.status}).` });
      }
      const json = (await response.json()) as { choices?: { message?: Message }[] };
      message = json.choices?.[0]?.message;
    } catch (e) {
      console.error("OpenAI request failed", e);
      return res.status(502).json({ error: "Couldn't reach the AI service." });
    }
    if (!message) return res.status(502).json({ error: "The AI gave an empty answer. Try again." });

    // No tool calls means this is the final answer.
    if (!message.tool_calls?.length) {
      return res.json({ answer: message.content?.trim() ?? "", queries });
    }

    messages.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls });
    for (const call of message.tool_calls) {
      let sql = "";
      try {
        sql = String(JSON.parse(call.function.arguments).query ?? "");
      } catch {
        // falls through to the empty-query error below
      }
      const result = sql ? await runQuery(req.userId, sql) : { error: "Missing query." };
      queries.push({ sql, rows: result.rows?.length, error: result.error });

      let content = result.error ? `ERROR: ${result.error}` : JSON.stringify(result.rows);
      if (content.length > MAX_TOOL_CHARS) content = content.slice(0, MAX_TOOL_CHARS) + " ...(truncated, aggregate in SQL instead)";
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }

  res.json({
    answer: "I couldn't work that out in a reasonable number of steps. Try rephrasing or asking something narrower.",
    queries,
  });
}
