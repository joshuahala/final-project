import type { Request, Response } from "express";
import { z } from "zod";

// Turns the week's numbers (worked out by the app, one fact per line) into a short written summary.
// The model only sees these lines, never the database, so it can't invent data it wasn't given.

const requestSchema = z.object({
  facts: z.array(z.string().trim().min(1).max(200)).min(1, "Nothing to summarize").max(60),
});

const SYSTEM_PROMPT = `You write the short summary at the top of a person's weekly time-tracking report.

You are given plain facts about their week, one per line. Write:
1. Two or three friendly sentences about how the week went: what stood out, how it compares with last week, and how goals and mood fit in if they are listed.
2. Then one line starting with "Next week:" with a single specific, realistic suggestion based on the facts.

Rules:
- Use only the facts given. Do not invent numbers, events, or reasons.
- If mood is linked to a category, say it tends to go together. Never say one causes the other.
- If the week is not finished, say "so far".
- Plain text only: no markdown, no bullet points, no headings. Under 90 words.`;

export async function weeklySummary(req: Request, res: Response) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "AI isn't set up (missing OPENAI_API_KEY on the server)." });

  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        temperature: 0.4,
        max_tokens: 250,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: parsed.data.facts.join("\n") },
        ],
      }),
    });
    if (!response.ok) {
      console.error("OpenAI error", response.status, await response.text());
      return res.status(502).json({ error: `The AI service returned an error (${response.status}).` });
    }
    const json = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const summary = json.choices?.[0]?.message?.content?.trim();
    if (!summary) return res.status(502).json({ error: "The AI gave an empty answer. Try again." });
    res.json({ summary });
  } catch (e) {
    console.error("OpenAI request failed", e);
    res.status(502).json({ error: "Couldn't reach the AI service." });
  }
}
