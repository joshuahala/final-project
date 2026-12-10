// Evening reminders. A scheduled job calls runReminders once an hour. A person is reminded when
// their local hour equals the hour they chose, they haven't been reminded today, and they haven't
// logged anything today. The time logic is pure so it can be tested without a database.

export type ReminderSetting = {
  user_id: string;
  hour: number;
  time_zone: string;
  skip_if_logged: boolean; // don't remind someone who already logged an event today
  last_sent_on: string | null; // local date, yyyy-MM-dd
};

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
  markSent: (userId: string, localDate: string) => Promise<void>;
};

export const REMINDER_PAYLOAD = JSON.stringify({
  title: "Timefulness",
  body: "How was your day? Log it and pick a mood.",
  url: "/?mood=1",
});

export async function runReminders(deps: ReminderDeps): Promise<{ checked: number; sent: number; skipped: number }> {
  const now = deps.now();
  const result = { checked: 0, sent: 0, skipped: 0 };
  for (const setting of await deps.listEnabled()) {
    result.checked++;
    try {
      if (!isDue(setting, now)) continue;
      const today = localDate(now, setting.time_zone);

      // Already logged something today: nothing to remind about (unless they asked for it anyway).
      if (setting.skip_if_logged && await deps.hasEventSince(setting.user_id, localDayStart(now, setting.time_zone))) {
        await deps.markSent(setting.user_id, today);
        result.skipped++;
        continue;
      }

      let delivered = false;
      for (const sub of await deps.subscriptionsFor(setting.user_id)) {
        try {
          await deps.send(sub, REMINDER_PAYLOAD);
          delivered = true;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // 404 / 410: the device unsubscribed or the browser dropped it. It will never work again.
          if (status === 404 || status === 410) await deps.deleteSubscription(sub.id);
          else console.error("Push failed", status ?? e);
        }
      }
      // Only count it as reminded if a device actually got it (a repeat run in the same hour can retry).
      if (delivered) {
        await deps.markSent(setting.user_id, today);
        result.sent++;
      }
    } catch (e) {
      // One person's problem must not stop everyone else's reminder.
      console.error("Reminder failed for a user", e);
    }
  }
  return result;
}
