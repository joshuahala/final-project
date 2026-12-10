import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isDue,
  isWeeklyDue,
  localDate,
  localDayStart,
  localHour,
  localWeekday,
  runReminders,
  type PushSub,
  type ReminderDeps,
  type ReminderSetting,
} from "./reminders.js";

const DENVER = "America/Denver";

describe("local time helpers", () => {
  it("reads the hour and date in the person's zone, not UTC", () => {
    const now = new Date("2026-12-10T03:30:00Z"); // 8:30 pm Dec 9 in Denver (UTC-7)
    assert.equal(localHour(now, DENVER), 20);
    assert.equal(localDate(now, DENVER), "2026-12-09");
  });

  it("finds local midnight", () => {
    const now = new Date("2026-12-10T03:30:00Z");
    assert.equal(localDayStart(now, DENVER).toISOString(), "2026-12-09T07:00:00.000Z");
  });

  it("handles the day daylight saving starts (23 hour day)", () => {
    const now = new Date("2026-03-08T20:00:00Z"); // afternoon of spring-forward in Denver
    assert.equal(localDayStart(now, DENVER).toISOString(), "2026-03-08T07:00:00.000Z");
  });
});

const setting = (over: Partial<ReminderSetting> = {}): ReminderSetting => ({
  user_id: "u1",
  enabled: true,
  hour: 20,
  time_zone: DENVER,
  skip_if_logged: true,
  last_sent_on: null,
  morning_enabled: false,
  morning_hour: 8,
  morning_last_sent_on: null,
  weekly_enabled: false,
  weekly_hour: 18,
  weekly_last_sent_on: null,
  ...over,
});

describe("isDue", () => {
  const eightPm = new Date("2026-12-10T03:00:00Z");
  it("is due in the chosen hour", () => assert.equal(isDue(setting(), eightPm), true));
  it("is not due in another hour", () => assert.equal(isDue(setting({ hour: 21 }), eightPm), false));
  it("is not due twice on one local day", () =>
    assert.equal(isDue(setting({ last_sent_on: "2026-12-09" }), eightPm), false));
  it("is due again the next day", () =>
    assert.equal(isDue(setting({ last_sent_on: "2026-12-08" }), eightPm), true));
  it("ignores an unknown time zone instead of throwing", () =>
    assert.equal(isDue(setting({ time_zone: "Not/AZone" }), eightPm), false));
});

function fakeDeps(over: Partial<ReminderDeps> & { logged?: boolean; subs?: PushSub[] } = {}) {
  const calls = { sent: [] as string[], deleted: [] as number[], marked: [] as string[] };
  const sub: PushSub = { id: 1, endpoint: "https://push.example/1", p256dh: "k", auth: "a" };
  const deps: ReminderDeps = {
    now: () => new Date("2026-12-10T03:00:00Z"),
    listEnabled: async () => [setting()],
    hasEventSince: async () => over.logged ?? false,
    subscriptionsFor: async () => over.subs ?? [sub],
    send: async (s) => void calls.sent.push(s.endpoint),
    deleteSubscription: async (id) => void calls.deleted.push(id),
    markSent: async (_u, d) => void calls.marked.push(d),
    ...over,
  };
  return { deps, calls };
}

describe("runReminders", () => {
  it("sends to a due person and records it", async () => {
    const { deps, calls } = fakeDeps();
    const r = await runReminders(deps);
    assert.deepEqual(calls.sent, ["https://push.example/1"]);
    assert.deepEqual(calls.marked, ["2026-12-09"]);
    assert.equal(r.sent, 1);
  });

  it("skips someone who already logged today", async () => {
    const { deps, calls } = fakeDeps({ logged: true });
    const r = await runReminders(deps);
    assert.deepEqual(calls.sent, []);
    assert.equal(r.skipped, 1);
  });

  it("still sends to someone who already logged when they turned skipping off", async () => {
    const { deps, calls } = fakeDeps({
      logged: true,
      listEnabled: async () => [setting({ skip_if_logged: false })],
    });
    const r = await runReminders(deps);
    assert.deepEqual(calls.sent, ["https://push.example/1"]);
    assert.equal(r.sent, 1);
  });

  it("removes a subscription the push service says is gone", async () => {
    const { deps, calls } = fakeDeps({
      send: async () => {
        throw Object.assign(new Error("gone"), { statusCode: 410 });
      },
    });
    const r = await runReminders(deps);
    assert.deepEqual(calls.deleted, [1]);
    assert.deepEqual(calls.marked, []);
    assert.equal(r.sent, 0);
  });

  it("does not mark someone with no devices as reminded", async () => {
    const { deps, calls } = fakeDeps({ subs: [] });
    await runReminders(deps);
    assert.deepEqual(calls.marked, []);
  });

  it("sends the morning message at the morning hour, even if they logged and evening is off", async () => {
    const payloads: string[] = [];
    const marked: string[] = [];
    const { deps } = fakeDeps({
      now: () => new Date("2026-12-10T15:00:00Z"), // 8 am in Denver
      logged: true,
      listEnabled: async () => [setting({ enabled: false, morning_enabled: true })],
      send: async (_s, payload) => void payloads.push(payload),
      markSent: async (_u, d, kind) => void marked.push(`${kind}:${d}`),
    });
    const r = await runReminders(deps);
    assert.equal(r.sent, 1);
    assert.equal(JSON.parse(payloads[0]).title, "Good morning!");
    assert.deepEqual(marked, ["morning:2026-12-10"]);
  });

  it("does not send the morning message twice in a day or when it's off", async () => {
    const morning = new Date("2026-12-10T15:00:00Z");
    const sent: string[] = [];
    const base = { now: () => morning, send: async (s: PushSub) => void sent.push(s.endpoint) };
    await runReminders(fakeDeps({ ...base, listEnabled: async () => [setting({ enabled: false, morning_enabled: true, morning_last_sent_on: "2026-12-10" })] }).deps);
    await runReminders(fakeDeps({ ...base, listEnabled: async () => [setting({ enabled: false })] }).deps);
    assert.deepEqual(sent, []);
  });

  it("keeps going when one person's reminder throws", async () => {
    const { deps, calls } = fakeDeps({
      listEnabled: async () => [setting({ user_id: "bad" }), setting({ user_id: "good" })],
      hasEventSince: async (id) => {
        if (id === "bad") throw new Error("db");
        return false;
      },
    });
    console.error = () => {};
    const r = await runReminders(deps);
    assert.equal(r.sent, 1);
    assert.equal(calls.sent.length, 1);
  });
});

describe("weekly report notification", () => {
  const sundayEvening = new Date("2026-12-14T01:00:00Z"); // 6 pm Sunday Dec 13 in Denver
  const weekly = (over: Partial<ReminderSetting> = {}) => setting({ enabled: false, weekly_enabled: true, ...over });

  it("reads the weekday in the person's zone", () => {
    assert.equal(localWeekday(sundayEvening, DENVER), 0);
    assert.equal(localWeekday(sundayEvening, "UTC"), 1); // already Monday in UTC
  });

  it("is due on Sunday in the chosen hour, once", () => {
    assert.equal(isWeeklyDue(weekly(), sundayEvening), true);
    assert.equal(isWeeklyDue(weekly({ weekly_hour: 9 }), sundayEvening), false);
    assert.equal(isWeeklyDue(weekly({ weekly_last_sent_on: "2026-12-13" }), sundayEvening), false);
    assert.equal(isWeeklyDue(weekly({ time_zone: "Not/AZone" }), sundayEvening), false);
  });

  it("is not due on other days", () => {
    const saturdayEvening = new Date("2026-12-13T01:00:00Z"); // 6 pm Saturday in Denver
    assert.equal(isWeeklyDue(weekly(), saturdayEvening), false);
  });

  it("sends a link to the report and records it", async () => {
    const payloads: string[] = [];
    const marked: string[] = [];
    const { deps } = fakeDeps({
      now: () => sundayEvening,
      listEnabled: async () => [weekly()],
      send: async (_s, payload) => void payloads.push(payload),
      markSent: async (_u, d, kind) => void marked.push(`${kind}:${d}`),
    });
    const r = await runReminders(deps);
    assert.equal(r.sent, 1);
    assert.equal(JSON.parse(payloads[0]).url, "/reports/weekly");
    assert.deepEqual(marked, ["weekly:2026-12-13"]);
  });

  it("doesn't send when it's turned off", async () => {
    const { deps, calls } = fakeDeps({ now: () => sundayEvening, listEnabled: async () => [weekly({ weekly_enabled: false })] });
    await runReminders(deps);
    assert.deepEqual(calls.sent, []);
  });
});
