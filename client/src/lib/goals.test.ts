import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Goal, TimeEvent } from './api.ts'
import {
  currentProgress,
  dailyShare,
  describeDays,
  minutesByDay,
  pastWeeks,
  weeksInARow,
  weekTarget,
} from './goals.ts'

// Wednesday, December 9, 2026 (the week runs Mon Dec 7 to Sun Dec 13), midday local time.
const WED = new Date(2026, 11, 9, 12, 0)

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 1,
  category_id: 1,
  kind: 'at_least',
  period: 'week',
  minutes: 300,
  days: [0, 1, 2, 3, 4, 5, 6],
  start_date: '2026-01-01',
  ...over,
})

/** minutes by "yyyy-MM-dd" */
const byDay = (entries: Record<string, number>) => new Map(Object.entries(entries))

describe('minutesByDay', () => {
  it("adds up one category's time per local day and ignores other categories", () => {
    const ev = (category_id: number, start: Date, duration: number): TimeEvent => ({
      id: Math.random(),
      description: 'x',
      start_time: start.toISOString(),
      end_time: start.toISOString(),
      duration,
      category_id,
      source: 'manual',
      client_id: null,
    })
    const map = minutesByDay(
      [ev(1, new Date(2026, 11, 7, 9), 30), ev(1, new Date(2026, 11, 7, 20), 45), ev(2, new Date(2026, 11, 7, 9), 99)],
      1,
    )
    assert.deepEqual([...map], [['2026-12-07', 75]])
  })
})

describe('weekly "at least"', () => {
  it("is on pace when it matches the days that are finished (today isn't counted yet)", () => {
    // 300 over 7 days; Mon and Tue are finished, so about 86 minutes are expected.
    const p = currentProgress(goal(), byDay({ '2026-12-07': 60, '2026-12-08': 30 }), WED)
    assert.equal(p.target, 300)
    assert.equal(p.actual, 90)
    assert.equal(p.pace, 86)
    assert.equal(p.status, 'on_pace')
  })

  it('is behind pace, and says what to do each remaining day', () => {
    const p = currentProgress(goal(), byDay({ '2026-12-07': 10 }), WED)
    assert.equal(p.status, 'behind')
    // 290 left over Wed to Sun (5 days) = 58 a day
    assert.match(p.message, /58m a day/)
  })

  it('is met once the total is reached', () => {
    assert.equal(currentProgress(goal(), byDay({ '2026-12-07': 300 }), WED).status, 'met')
  })

  it('only counts the chosen days', () => {
    const g = goal({ days: [1, 3, 5], minutes: 180 })
    // Time on Tuesday (not a goal day) doesn't count.
    const p = currentProgress(g, byDay({ '2026-12-08': 500, '2026-12-07': 60 }), WED)
    assert.equal(p.actual, 60)
    assert.equal(p.target, 180)
  })
})

describe('weekly "at most"', () => {
  it('is fine under the allowance through today', () => {
    // 210 a week, 7 days, Mon-Wed used so far: allowance 90.
    const p = currentProgress(goal({ kind: 'at_most', minutes: 210 }), byDay({ '2026-12-07': 60 }), WED)
    assert.equal(p.pace, 90)
    assert.equal(p.status, 'ok')
  })

  it('warns when using the allowance faster than pace', () => {
    const p = currentProgress(goal({ kind: 'at_most', minutes: 210 }), byDay({ '2026-12-07': 120 }), WED)
    assert.equal(p.status, 'warn')
  })

  it('is over once the limit is passed', () => {
    const p = currentProgress(goal({ kind: 'at_most', minutes: 210 }), byDay({ '2026-12-07': 211 }), WED)
    assert.equal(p.status, 'over')
    assert.match(p.message, /Over by 1m/)
  })
})

describe('daily goals', () => {
  it('"at least" shows what is left today, then is met', () => {
    const g = goal({ period: 'day', minutes: 60 })
    assert.equal(currentProgress(g, byDay({ '2026-12-09': 20 }), WED).message, '40m to go today')
    assert.equal(currentProgress(g, byDay({ '2026-12-09': 60 }), WED).status, 'met')
  })

  it('"at most" warns near the limit and goes over past it', () => {
    const g = goal({ kind: 'at_most', period: 'day', minutes: 100 })
    assert.equal(currentProgress(g, byDay({ '2026-12-09': 50 }), WED).status, 'ok')
    assert.equal(currentProgress(g, byDay({ '2026-12-09': 85 }), WED).status, 'warn')
    assert.equal(currentProgress(g, byDay({ '2026-12-09': 101 }), WED).status, 'over')
  })

  it('has no goal on a day that is not chosen', () => {
    const g = goal({ period: 'day', minutes: 60, days: [1, 2] }) // Mon, Tue
    assert.equal(currentProgress(g, byDay({}), WED).status, 'rest')
  })
})

describe('start date', () => {
  it('has not started yet', () => {
    const g = goal({ period: 'day', minutes: 60, start_date: '2026-12-11' })
    assert.equal(currentProgress(g, byDay({}), WED).status, 'upcoming')
  })

  it("scales a weekly target to the days that count in the first week, so it doesn't start behind", () => {
    // Started Tuesday: Tue to Sun is 6 of 7 days.
    const g = goal({ start_date: '2026-12-08', minutes: 700 })
    const p = currentProgress(g, byDay({ '2026-12-07': 999 }), WED) // Monday is before the start
    assert.equal(p.target, 600)
    assert.equal(p.actual, 0)
  })

  it('weekTarget never reaches zero', () => {
    assert.equal(weekTarget(goal({ minutes: 1 }), 1), 1)
  })
})

describe('past weeks', () => {
  it('judges a weekly goal week by week, newest first, and skips weeks before the start', () => {
    const g = goal({ start_date: '2026-11-23', minutes: 100 })
    const history = pastWeeks(
      g,
      byDay({ '2026-12-01': 120, '2026-11-24': 50 }), // last week (Nov 30 - Dec 6) met, the week before not
      WED,
      8,
    )
    assert.equal(history.length, 2) // Nov 30 and Nov 23 only
    assert.deepEqual(history.map((h) => h.met), [true, false])
    assert.equal(weeksInARow(history), 1)
  })

  it('judges a daily goal by how many of the days hit it', () => {
    const g = goal({ period: 'day', minutes: 30, days: [1, 2, 3] }) // Mon-Wed
    const [last] = pastWeeks(g, byDay({ '2026-11-30': 30, '2026-12-01': 45, '2026-12-02': 10 }), WED, 1)
    assert.equal(last.daysMet, 2)
    assert.equal(last.daysTotal, 3)
    assert.equal(last.met, false)
  })

  it('"at most" weeks with no time at all count as met', () => {
    const g = goal({ kind: 'at_most', minutes: 60 })
    assert.equal(pastWeeks(g, byDay({}), WED, 1)[0].met, true)
  })
})

describe('labels', () => {
  it('describes days', () => {
    assert.equal(describeDays([0, 1, 2, 3, 4, 5, 6]), 'Every day')
    assert.equal(describeDays([1, 2, 3, 4, 5]), 'Weekdays')
    assert.equal(describeDays([6, 0]), 'Weekends')
    assert.equal(describeDays([0, 5, 1]), 'Mon, Fri, Sun')
  })

  it('splits a weekly goal into an even daily share', () => {
    assert.equal(dailyShare(goal({ minutes: 300, days: [1, 2, 3] })), 100)
    assert.equal(dailyShare(goal({ period: 'day', minutes: 45 })), 45)
  })
})
