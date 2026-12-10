// Evening and morning reminders. A scheduled job calls runReminders once an hour. A person is reminded when
// their local hour equals the hour they chose, they haven't been reminded today, and they haven't
// logged anything today. The time logic is pure so it can be tested without a database.

export type ReminderSetting = {
  user_id: string;
  enabled: boolean; // evening reminder on
  hour: number;
  time_zone: string;
  skip_if_logged: boolean; // don't remind someone who already logged an event today
  last_sent_on: string | null; // local date, yyyy-MM-dd
  morning_enabled: boolean; // morning pep-talk on
  morning_hour: number;
  morning_last_sent_on: string | null;
  weekly_enabled: boolean; // Sunday "your week in review" on
  weekly_hour: number;
  weekly_last_sent_on: string | null;
};

export type ReminderKind = "evening" | "morning" | "weekly";

export type PushSub = { id: number; endpoint: string; p256dh: string; auth: string };

/** True if the name is a time zone this runtime knows (so a bad value can't break the hourly run). */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 0 = Sunday ... 6 = Saturday, in that time zone. */
export function localWeekday(now: Date, tz: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(now);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

function localParts(now: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") };
}

export function localHour(now: Date, tz: string): number {
  return localParts(now, tz).hour;
}

/** The local calendar date, as yyyy-MM-dd. */
export function localDate(now: Date, tz: string): string {
  const { year, month, day } = localParts(now, tz);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The instant the local day containing `now` began (midnight in that time zone). */
export function localDayStart(now: Date, tz: string): Date {
  const { year, month, day } = localParts(now, tz);
  const wallClockAsUtc = Date.UTC(year, month - 1, day);
  // The zone's offset can differ between the guess and the real midnight (daylight saving), so refine once.
  let guess = wallClockAsUtc - offsetMs(new Date(wallClockAsUtc), tz);
  guess = wallClockAsUtc - offsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** Milliseconds the zone is ahead of UTC at that instant. */
function offsetMs(at: Date, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(p.find((x) => x.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Is it this person's reminder hour, and haven't they been reminded today? */
export function isDue(setting: ReminderSetting, now: Date): boolean {
  if (!isValidTimeZone(setting.time_zone)) return false;
  return localHour(now, setting.time_zone) === setting.hour && setting.last_sent_on !== localDate(now, setting.time_zone);
}

/** Same check for the morning message. */
export function isMorningDue(setting: ReminderSetting, now: Date): boolean {
  if (!isValidTimeZone(setting.time_zone)) return false;
  return (
    localHour(now, setting.time_zone) === setting.morning_hour &&
    setting.morning_last_sent_on !== localDate(now, setting.time_zone)
  );
}

/** Sunday, in their chosen hour, and not already sent today. */
export function isWeeklyDue(setting: ReminderSetting, now: Date): boolean {
  if (!isValidTimeZone(setting.time_zone)) return false;
  return (
    localWeekday(now, setting.time_zone) === 0 &&
    localHour(now, setting.time_zone) === setting.weekly_hour &&
    setting.weekly_last_sent_on !== localDate(now, setting.time_zone)
  );
}

export type ReminderDeps = {
  now: () => Date;
  /** Settings of everyone who has reminders turned on. */
  listEnabled: () => Promise<ReminderSetting[]>;
  /** Has the person logged an event that started at or after `since`? */
  hasEventSince: (userId: string, since: Date) => Promise<boolean>;
  subscriptionsFor: (userId: string) => Promise<PushSub[]>;
  /** Resolves when sent. Rejects with a statusCode when the push service refuses. */
  send: (sub: PushSub, payload: string) => Promise<void>;
  deleteSubscription: (id: number) => Promise<void>;
  markSent: (userId: string, localDate: string, kind: ReminderKind) => Promise<void>;
};

export const REMINDER_PAYLOAD = JSON.stringify({
  title: "Timefulness",
  body: "How was your day? Log it and pick a mood.",
  url: "/?mood=1",
  tag: "evening-reminder",
});

export const MORNING_PAYLOAD = JSON.stringify({
  title: "Good morning!",
  body: "Have a good day and accomplish your goals.",
  url: "/",
  tag: "morning-reminder",
});

export const WEEKLY_PAYLOAD = JSON.stringify({
  title: "Your week in review",
  body: "See where your time went, how your goals did, and how the week felt.",
  url: "/reports/weekly",
  tag: "weekly-report",
});

/** Sends to every device of the person. True if at least one device got it. */
async function deliver(deps: ReminderDeps, userId: string, payload: string): Promise<boolean> {
  let delivered = false;
  for (const sub of await deps.subscriptionsFor(userId)) {
    try {
      await deps.send(sub, payload);
      delivered = true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404 / 410: the device unsubscribed or the browser dropped it. It will never work again.
      if (status === 404 || status === 410) await deps.deleteSubscription(sub.id);
      else console.error("Push failed", status ?? e);
    }
  }
  return delivered;
}

export async function runReminders(deps: ReminderDeps): Promise<{ checked: number; sent: number; skipped: number }> {
  const now = deps.now();
  const result = { checked: 0, sent: 0, skipped: 0 };
  for (const setting of await deps.listEnabled()) {
    result.checked++;
    const today = isValidTimeZone(setting.time_zone) ? localDate(now, setting.time_zone) : "";

    // Morning message: always sent when due, whatever they've logged.
    try {
      if (setting.morning_enabled && isMorningDue(setting, now)) {
        if (await deliver(deps, setting.user_id, MORNING_PAYLOAD)) {
          await deps.markSent(setting.user_id, today, "morning");
          result.sent++;
        }
      }
    } catch (e) {
      console.error("Morning reminder failed for a user", e);
    }

    // Weekly report: Sunday only, whatever they've logged.
    try {
      if (setting.weekly_enabled && isWeeklyDue(setting, now)) {
        if (await deliver(deps, setting.user_id, WEEKLY_PAYLOAD)) {
          await deps.markSent(setting.user_id, today, "weekly");
          result.sent++;
        }
      }
    } catch (e) {
      console.error("Weekly report reminder failed for a user", e);
    }

    try {
      if (!setting.enabled || !isDue(setting, now)) continue;

      // Already logged something today: nothing to remind about (unless they asked for it anyway).
      if (setting.skip_if_logged && await deps.hasEventSince(setting.user_id, localDayStart(now, setting.time_zone))) {
        await deps.markSent(setting.user_id, today, "evening");
        result.skipped++;
        continue;
      }

      // Only count it as reminded if a device actually got it (a repeat run in the same hour can retry).
      if (await deliver(deps, setting.user_id, REMINDER_PAYLOAD)) {
        await deps.markSent(setting.user_id, today, "evening");
        result.sent++;
      }
    } catch (e) {
      // One person's problem must not stop everyone else's reminder.
      console.error("Reminder failed for a user", e);
    }
  }
  return result;
}
