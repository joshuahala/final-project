import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { goalProgress, type GoalRow } from "./goalProgress.js";

// The week of Mon 2026-12-07 to Sun 2026-12-13.
const WEEK = "2026-12-07";
const goal = (over: Partial<GoalRow> = {}): GoalRow => ({
  category_id: 1,
  kind: "at_least",
  period: "week",
  minutes: 300,
  days: [0, 1, 2, 3, 4, 5, 6],
  start_date: "2026-01-01",
  ...over,
});
const minutes = (entries: Record<string, number>) => () => new Map(Object.entries(entries));

describe("goalProgress", () => {
  it("shows how far along a weekly goal is, and when it is met", () => {
    const half = goalProgress([goal()], minutes({ "2026-12-07": 150 }), WEEK, "2026-12-09");
    assert.deepEqual(half, [{ category_id: 1, scope: "week", progress: 0.5, met: false }]);
    const done = goalProgress([goal()], minutes({ "2026-12-07": 400 }), WEEK, "2026-12-09");
    assert.deepEqual(done, [{ category_id: 1, scope: "week", progress: 1, met: true }]);
  });

  it("judges a daily goal by today while the week is in progress", () => {
    const g = goal({ period: "day", minutes: 60 });
    assert.deepEqual(goalProgress([g], minutes({ "2026-12-09": 30 }), WEEK, "2026-12-09"), [
      { category_id: 1, scope: "today", progress: 0.5, met: false },
    ]);
    assert.equal(goalProgress([g], minutes({ "2026-12-09": 60 }), WEEK, "2026-12-09")[0].met, true);
  });

  it("skips a daily goal on a day it doesn't apply", () => {
    const g = goal({ period: "day", minutes: 60, days: [1] }); // Mondays only
    assert.deepEqual(goalProgress([g], minutes({}), WEEK, "2026-12-09"), []);
  });

  it("counts the days met for a daily goal once the week is over", () => {
    const g = goal({ period: "day", minutes: 60, days: [1, 2] });
    const result = goalProgress([g], minutes({ "2026-12-07": 60, "2026-12-08": 10 }), WEEK, "2026-12-14");
    assert.deepEqual(result, [{ category_id: 1, scope: "week", progress: 0.5, met: false }]);
  });

  it("treats staying under an at-most goal as met, and going over as not", () => {
    const g = goal({ kind: "at_most", minutes: 100 });
    assert.equal(goalProgress([g], minutes({ "2026-12-07": 80 }), WEEK, "2026-12-09")[0].met, true);
    const over = goalProgress([g], minutes({ "2026-12-07": 200 }), WEEK, "2026-12-09")[0];
    assert.equal(over.met, false);
    assert.equal(over.progress, 0.5);
  });

  it("leaves out goals that start after the week, and returns nothing for a future week", () => {
    assert.deepEqual(goalProgress([goal({ start_date: "2026-12-20" })], minutes({}), WEEK, "2026-12-14"), []);
    assert.deepEqual(goalProgress([goal()], minutes({}), WEEK, "2026-12-01"), []);
  });

  it("scales a weekly target to the days that count in a first partial week", () => {
    // 300 minutes over 7 days, starting Thursday: 4 counting days = 171 minutes
    const result = goalProgress([goal({ start_date: "2026-12-10" })], minutes({ "2026-12-10": 171 }), WEEK, "2026-12-14");
    assert.equal(result[0].met, true);
  });
});
