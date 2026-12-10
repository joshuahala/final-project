// How a person's goals are going, reduced to what a friend may see: a fill amount and met / not met.
// The amounts, the kind (at least / at most) and the days of a goal never leave the server.
//
// The rules match the app's own goal rules (client/src/lib/goals.ts): weeks start on Monday, time
// counts on the day an event started, days before a goal's start date don't count, and a weekly
// goal's target is scaled to the days that do count. Dates are "yyyy-MM-dd" strings.

export type GoalRow = {
  category_id: number;
  kind: "at_least" | "at_most";
  period: "day" | "week";
  minutes: number;
  days: number[]; // 0 = Sunday ... 6 = Saturday
  start_date: string;
};

export type GoalProgress = {
  category_id: number;
  /** today = a daily goal in the week in progress, week = everything else (a whole week) */
  scope: "today" | "week";
  /** 0 to 1, how full the circle is */
  progress: number;
  met: boolean;
};

const DAY_MS = 24 * 3600 * 1000;
const keyOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The seven keys of the week starting at `weekStart`. */
export function weekKeys(weekStart: string): string[] {
  const start = Date.parse(`${weekStart}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => keyOf(start + i * DAY_MS));
}

const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
const round = (n: number) => Math.round(n * 100) / 100;

/** Judges one amount against a limit. Staying under an "at most" goal is shown as a full circle. */
function judge(kind: GoalRow["kind"], actual: number, target: number) {
  if (kind === "at_least") return { met: actual >= target, progress: Math.min(1, actual / target) };
  return { met: actual <= target, progress: actual <= target ? 1 : Math.min(1, target / actual) };
}

/**
 * `minutesByDay`: minutes per day for each category (the goal's own category is looked up in it).
 * `today` decides whether the week is finished (today is after its last day) or still going.
 */
export function goalProgress(
  goals: GoalRow[],
  minutesByDay: (categoryId: number) => Map<string, number>,
  weekStart: string,
  today: string,
): GoalProgress[] {
  const keys = weekKeys(weekStart);
  const complete = today > keys[6];
  if (today < keys[0]) return []; // a week that hasn't started

  const out: GoalProgress[] = [];
  for (const goal of goals) {
    const byDay = minutesByDay(goal.category_id);
    const counting = keys.filter((k) => goal.days.includes(weekday(k)) && k >= goal.start_date);

    if (goal.period === "day") {
      if (complete) {
        if (counting.length === 0) continue;
        const daysMet = counting.filter((k) => judge(goal.kind, byDay.get(k) ?? 0, goal.minutes).met).length;
        out.push({ category_id: goal.category_id, scope: "week", progress: round(daysMet / counting.length), met: daysMet === counting.length });
      } else if (counting.includes(today)) {
        out.push({ category_id: goal.category_id, scope: "today", ...roundProgress(judge(goal.kind, byDay.get(today) ?? 0, goal.minutes)) });
      }
      continue;
    }

    if (counting.length === 0) continue;
    const target = Math.max(1, Math.round((goal.minutes * counting.length) / goal.days.length));
    const actual = counting.reduce((sum, k) => sum + (byDay.get(k) ?? 0), 0);
    out.push({ category_id: goal.category_id, scope: "week", ...roundProgress(judge(goal.kind, actual, target)) });
  }
  return out;
}

const roundProgress = (j: { met: boolean; progress: number }) => ({ met: j.met, progress: round(j.progress) });
