import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { DayMood, Goal, TimeEvent } from './api.ts'
import { buildWeeklyReport, formatDelta, moodInsight } from './weeklyReport.ts'

// Monday Dec 7 2026 to Sunday Dec 13 2026 (local time).
const WEEK = new Date(2026, 11, 7)
const AFTER = new Date(2026, 11, 14, 9) // Monday morning: the week is over
const DURING = new Date(2026, 11, 10, 12) // Thursday: the week is still going

let nextId = 1
/** An event that starts at hour:00 on a day, `day` days after Monday Dec 7 2026 (negative = earlier). */
function ev(description: string, day: number, minutes: number, category_id = 1, hour = 9): TimeEvent {
  const start = new Date(2026, 11, 7 + day, hour, 0)
  const end = new Date(start.getTime() + minutes * 60000)
  return {
    id: nextId++,
    description,
    start_time: start.toISOString(),
    end_time: end.toISOString(),
    duration: minutes,
    category_id,
    source: 'manual',
    client_id: null,
  }
}

const build = (events: TimeEvent[], extra: Partial<Parameters<typeof buildWeeklyReport>[0]> = {}) =>
  buildWeeklyReport({ events, categoryIds: [1, 2], goals: [], moods: [], weekStart: WEEK, now: AFTER, ...extra })

describe('totals and categories', () => {
  it('counts only this week, with last week alongside', () => {
    const r = build([ev('Gym', 0, 60, 2), ev('Study', 1, 120, 1), ev('Study', -3, 30, 1), ev('Old', -20, 500, 1), ev('Later', 8, 500, 1)])
    assert.equal(r.totalMinutes, 180)
    assert.equal(r.prevTotalMinutes, 30)
    assert.deepEqual(r.categories.map((c) => [c.id, c.minutes, c.prevMinutes]), [[1, 120, 30], [2, 60, 0]])
  })

  it('keeps a category that only had time last week', () => {
    const r = build([ev('Study', 0, 60, 1), ev('Gym', -2, 45, 2)])
    assert.deepEqual(r.categories.map((c) => [c.id, c.minutes, c.prevMinutes]), [[1, 60, 0], [2, 0, 45]])
  })

  it('marks the current week as not complete', () => {
    assert.equal(build([], { now: DURING }).complete, false)
    assert.equal(build([]).complete, true)
  })

  it('handles an empty week', () => {
    const r = build([])
    assert.equal(r.totalMinutes, 0)
    assert.equal(r.topEvents.length, 0)
    assert.equal(r.busiestDay, null)
    assert.equal(r.mood.average, null)
  })
})

describe('top events', () => {
  it('merges names that differ by case and spaces, keeps the top three', () => {
    const r = build([
      ev('Study', 0, 60), ev(' study ', 1, 60), ev('Gym', 2, 90, 2), ev('Read', 3, 30), ev('Walk', 4, 10),
    ])
    assert.deepEqual(r.topEvents.map((e) => [e.name, e.minutes, e.count]), [['Study', 120, 2], ['Gym', 90, 1], ['Read', 30, 1]])
  })

  it('knows last week for each', () => {
    const r = build([ev('Study', 0, 60), ev('study', -5, 45)])
    assert.equal(r.topEvents[0].prevMinutes, 45)
  })
})

describe('highlights data', () => {
  it('finds the busiest day, logged days and longest event', () => {
    const long = ev('Hike', 5, 300)
    const r = build([ev('A', 0, 30), ev('B', 0, 30), long])
    assert.equal(r.loggedDays, 2)
    assert.equal(r.busiestDay?.minutes, 300)
    assert.equal(r.longestEvent?.id, long.id)
  })

  it('lists names never seen before this week as new', () => {
    const r = build([ev('Study', -9, 30), ev('Study', 0, 30), ev('Pottery', 1, 30)])
    assert.deepEqual(r.newEventNames, ['Pottery'])
  })
})

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 1, category_id: 1, kind: 'at_least', period: 'week', minutes: 300, days: [0, 1, 2, 3, 4, 5, 6], start_date: '2026-01-01', ...over,
})

describe('goals', () => {
  it('says whether a weekly goal was met, with streaks', () => {
    const events = [ev('S', 0, 300), ev('S', -7, 300), ev('S', -14, 300), ev('S', -21, 10)]
    const [o] = build(events, { goals: [goal()] }).goals
    assert.equal(o.result.met, true)
    assert.equal(o.metStreak, 3)
    assert.equal(o.missStreak, 0)
  })

  it('reports how close a miss was', () => {
    const [o] = build([ev('S', 0, 200)], { goals: [goal()] }).goals
    assert.equal(o.result.met, false)
    assert.ok(Math.abs(o.closeness - 200 / 300) < 1e-9)
  })

  it('judges an at-most goal', () => {
    const [o] = build([ev('S', 0, 100)], { goals: [goal({ kind: 'at_most', minutes: 120 })] }).goals
    assert.equal(o.result.met, true)
  })

  it('skips a goal that started after the week', () => {
    assert.equal(build([], { goals: [goal({ start_date: '2026-12-20' })] }).goals.length, 0)
  })

  it('suggests raising after three weeks met, lowering after three missed, only when the week is over', () => {
    const threeWeeks = goal({ start_date: '2026-11-23' }) // a Monday, so exactly three counting weeks
    const met = [0, -7, -14].map((d) => ev('S', d, 400))
    assert.equal(build(met, { goals: [threeWeeks] }).suggestions[0]?.kind, 'raise')
    assert.equal(build(met, { goals: [threeWeeks], now: DURING }).suggestions.length, 0)
    const missed = [0, -7, -14].map((d) => ev('S', d, 10))
    const s = build(missed, { goals: [threeWeeks] }).suggestions[0]
    assert.equal(s?.kind, 'lower')
    assert.equal(s?.weeks, 3)
  })
})

describe('mood', () => {
  const moods: DayMood[] = [
    { day: '2026-12-07', mood: 4 },
    { day: '2026-12-08', mood: 2 },
    { day: '2026-12-09', mood: 5 },
    { day: '2026-11-30', mood: 3 },
  ]

  it('averages the week, finds best and worst, and compares with last week', () => {
    const r = build([ev('Study', 2, 60)], { moods })
    assert.ok(Math.abs(r.mood.average! - 11 / 3) < 1e-9)
    assert.equal(r.mood.best?.key, '2026-12-09')
    assert.equal(r.mood.best?.topEvent, 'Study')
    assert.equal(r.mood.worst?.key, '2026-12-08')
    assert.equal(r.mood.prevAverage, 3)
    assert.equal(r.mood.rated, 3)
  })

  it('has no worst day when every day felt the same', () => {
    const r = build([], { moods: [{ day: '2026-12-07', mood: 3 }, { day: '2026-12-08', mood: 3 }] })
    assert.equal(r.mood.worst, null)
  })
})

describe('moodInsight', () => {
  /** 8 days with an hour of category 2 and mood `a`, 8 days without and mood `b`. */
  function data(a: number, b: number) {
    const events: TimeEvent[] = []
    const moods: DayMood[] = []
    for (let i = 0; i < 16; i++) {
      const day = new Date(2026, 10, 1 + i) // Nov 1 + i (Dec 7 is day 0 of WEEK, so Nov 1 is -36)
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      const withIt = i % 2 === 0
      if (withIt) events.push(ev('Gym', -36 + i, 60, 2))
      moods.push({ day: key, mood: withIt ? a : b })
    }
    return { events, moods }
  }

  it('reports a clear difference', () => {
    const { events, moods } = data(5, 3)
    const insight = moodInsight(events, moods, [2])
    assert.equal(insight?.categoryId, 2)
    assert.equal(insight?.withAverage, 5)
    assert.equal(insight?.withoutAverage, 3)
  })

  it('says nothing without enough rated days or a real difference', () => {
    assert.equal(moodInsight([], [{ day: '2026-12-07', mood: 5 }], [2]), null)
    const { events, moods } = data(4, 4)
    assert.equal(moodInsight(events, moods, [2]), null)
  })
})

describe('formatDelta', () => {
  it('shows direction and size', () => {
    assert.equal(formatDelta(125), '+2h 5m')
    assert.equal(formatDelta(-30), '-30m')
    assert.equal(formatDelta(0), 'same')
  })
})
