import { addDays, format } from 'date-fns'
import type { DayMood, Goal, TimeEvent } from './api.ts'
import { minutesByDay, pastWeeks, weekStartOf, weeksInARow, type WeekResult } from './goals.ts'
import { dayKey } from './mood.ts'
import { formatDuration } from './time.ts'

// Everything on the weekly report page is worked out here from the events, goals and moods the app
// already has, so the report works offline and can be tested without a browser. Weeks run Monday to
// Sunday and time counts on the day an event started, like the rest of the app.

/** Same idea as eventKey in eventStats.ts: names that differ only in case or outer spaces are one event. */
const nameKey = (description: string) => description.trim().toLowerCase()

export type CategoryTotal = { id: number; minutes: number; prevMinutes: number }
export type TopEvent = { key: string; name: string; minutes: number; count: number; prevMinutes: number }

export type GoalOutcome = {
  goal: Goal
  result: WeekResult
  /** Finished weeks in a row, ending with this one, in which the goal was met. */
  metStreak: number
  /** Weeks in a row, ending with this one, in which it was missed. */
  missStreak: number
  /** How close a missed goal came, 0 to 1 (1 = almost). 1 when it was met. */
  closeness: number
}

export type MoodDay = { key: string; date: Date; mood: number | null; topEvent: string | null }

export type MoodSummary = {
  days: MoodDay[]
  rated: number
  average: number | null
  prevAverage: number | null
  best: MoodDay | null
  worst: MoodDay | null
}

export type MoodInsight = {
  categoryId: number
  /** Average mood on days with at least `minutes` in the category, and on the other days. */
  withAverage: number
  withoutAverage: number
  withDays: number
  withoutDays: number
  minutes: number
}

export type GoalSuggestion = { goal: Goal; kind: 'raise' | 'lower'; weeks: number }

export type WeeklyReport = {
  weekStart: Date
  /** The whole week is over. A report for the current week is "so far". */
  complete: boolean
  totalMinutes: number
  prevTotalMinutes: number
  /** Biggest first. Includes categories that only had time last week. */
  categories: CategoryTotal[]
  topEvents: TopEvent[]
  days: { date: Date; key: string; minutes: number }[]
  loggedDays: number
  busiestDay: { date: Date; minutes: number } | null
  longestEvent: TimeEvent | null
  /** Event names logged this week that never appeared before it. */
  newEventNames: string[]
  goals: GoalOutcome[]
  suggestions: GoalSuggestion[]
  mood: MoodSummary
  moodInsight: MoodInsight | null
}

const MINUTES_FOR_INSIGHT = 60
const MIN_RATED_DAYS = 14
const MIN_GROUP_DAYS = 4
const MIN_MOOD_DIFFERENCE = 0.5

function sum(events: TimeEvent[]) {
  return events.reduce((total, e) => total + e.duration, 0)
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

/** The event with the most time on one day, or null for a day with nothing logged. */
function topEventOn(events: TimeEvent[], key: string): string | null {
  const totals = new Map<string, { name: string; minutes: number }>()
  for (const e of events) {
    if (dayKey(new Date(e.start_time)) !== key) continue
    const k = nameKey(e.description)
    const entry = totals.get(k) ?? { name: e.description.trim(), minutes: 0 }
    entry.minutes += e.duration
    totals.set(k, entry)
  }
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes)[0]?.name ?? null
}

function groupByName(events: TimeEvent[]) {
  const groups = new Map<string, { name: string; minutes: number; count: number; variants: Map<string, number> }>()
  for (const e of events) {
    const key = nameKey(e.description)
    const entry = groups.get(key) ?? { name: '', minutes: 0, count: 0, variants: new Map() }
    entry.minutes += e.duration
    entry.count++
    const spelling = e.description.trim()
    entry.variants.set(spelling, (entry.variants.get(spelling) ?? 0) + 1)
    groups.set(key, entry)
  }
  for (const entry of groups.values()) {
    // Show the spelling used most often
    entry.name = [...entry.variants.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }
  return groups
}

/**
 * "Do you feel better on days you do X?" Compares the average mood on days with an hour or more in a
 * category to the other rated days. Only reported once there is enough data to mean something, and
 * only the strongest difference. It is a tendency, not proof of cause.
 */
export function moodInsight(events: TimeEvent[], moods: DayMood[], categoryIds: number[]): MoodInsight | null {
  if (moods.length < MIN_RATED_DAYS) return null
  let best: MoodInsight | null = null
  for (const categoryId of categoryIds) {
    const byDay = minutesByDay(events, categoryId)
    const withDays: number[] = []
    const withoutDays: number[] = []
    for (const m of moods) {
      ;((byDay.get(m.day) ?? 0) >= MINUTES_FOR_INSIGHT ? withDays : withoutDays).push(m.mood)
    }
    if (withDays.length < MIN_GROUP_DAYS || withoutDays.length < MIN_GROUP_DAYS) continue
    const withAverage = average(withDays)!
    const withoutAverage = average(withoutDays)!
    if (Math.abs(withAverage - withoutAverage) < MIN_MOOD_DIFFERENCE) continue
    const stronger = !best || Math.abs(withAverage - withoutAverage) > Math.abs(best.withAverage - best.withoutAverage)
    if (stronger) {
      best = {
        categoryId,
        withAverage,
        withoutAverage,
        withDays: withDays.length,
        withoutDays: withoutDays.length,
        minutes: MINUTES_FOR_INSIGHT,
      }
    }
  }
  return best
}

export function buildWeeklyReport(input: {
  events: TimeEvent[]
  categoryIds: number[]
  goals: Goal[]
  /** Any ratings you have; the ones after the report week are ignored. */
  moods: DayMood[]
  weekStart: Date
  now: Date
}): WeeklyReport {
  const { events, goals, categoryIds, now } = input
  const weekStart = weekStartOf(input.weekStart)
  const weekEnd = addDays(weekStart, 7)
  const prevStart = addDays(weekStart, -7)

  const thisWeek = events.filter((e) => {
    const t = new Date(e.start_time)
    return t >= weekStart && t < weekEnd
  })
  const lastWeek = events.filter((e) => {
    const t = new Date(e.start_time)
    return t >= prevStart && t < weekStart
  })

  // Categories
  const totals = new Map<number, CategoryTotal>()
  const bump = (e: TimeEvent, field: 'minutes' | 'prevMinutes') => {
    const entry = totals.get(e.category_id) ?? { id: e.category_id, minutes: 0, prevMinutes: 0 }
    entry[field] += e.duration
    totals.set(e.category_id, entry)
  }
  for (const e of thisWeek) bump(e, 'minutes')
  for (const e of lastWeek) bump(e, 'prevMinutes')
  const categories = [...totals.values()].sort((a, b) => b.minutes - a.minutes || b.prevMinutes - a.prevMinutes)

  // Top events
  const prevGroups = groupByName(lastWeek)
  const topEvents = [...groupByName(thisWeek).entries()]
    .map(([key, g]) => ({ key, name: g.name, minutes: g.minutes, count: g.count, prevMinutes: prevGroups.get(key)?.minutes ?? 0 }))
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name))
    .slice(0, 3)

  // Days
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i)
    return { date, key: dayKey(date), minutes: 0 }
  })
  for (const e of thisWeek) {
    const day = days.find((d) => d.key === dayKey(new Date(e.start_time)))
    if (day) day.minutes += e.duration
  }
  const busiest = days.reduce((a, b) => (b.minutes > a.minutes ? b : a), days[0])

  const longestEvent = thisWeek.reduce<TimeEvent | null>((a, b) => (!a || b.duration > a.duration ? b : a), null)

  const knownBefore = new Set(events.filter((e) => new Date(e.start_time) < weekStart).map((e) => nameKey(e.description)))
  const newEventNames = [...groupByName(thisWeek).entries()].filter(([key]) => !knownBefore.has(key)).map(([, g]) => g.name)

  const complete = now >= weekEnd

  // Goals
  const goalOutcomes: GoalOutcome[] = []
  const thisKey = dayKey(weekStart)
  for (const goal of goals) {
    const byDay = minutesByDay(events, goal.category_id)
    // Asking "as of next week" makes the report week the newest finished week.
    const results = pastWeeks(goal, byDay, weekEnd, 12)
    const result = results[0]
    if (!result || dayKey(result.weekStart) !== thisKey) continue // the goal didn't count that week
    const firstMet = results.findIndex((r) => r.met)
    const closeness = result.met
      ? 1
      : goal.kind === 'at_least'
        ? result.target ? Math.min(1, result.actual / result.target) : 0
        : result.actual ? Math.min(1, result.target / result.actual) : 1
    goalOutcomes.push({
      goal,
      result,
      metStreak: weeksInARow(results),
      missStreak: result.met ? 0 : firstMet === -1 ? results.length : firstMet,
      closeness,
    })
  }

  const suggestions: GoalSuggestion[] = []
  if (complete) {
    for (const o of goalOutcomes) {
      if (o.metStreak >= 3) suggestions.push({ goal: o.goal, kind: 'raise', weeks: o.metStreak })
      else if (o.missStreak >= 3) suggestions.push({ goal: o.goal, kind: 'lower', weeks: o.missStreak })
    }
  }

  // Mood
  const moodByDay = new Map(input.moods.map((m) => [m.day, m.mood]))
  const moodDays: MoodDay[] = days.map((d) => ({
    key: d.key,
    date: d.date,
    mood: moodByDay.get(d.key) ?? null,
    topEvent: topEventOn(thisWeek, d.key),
  }))
  const rated = moodDays.filter((d) => d.mood !== null)
  const best = rated.reduce<MoodDay | null>((a, b) => (!a || b.mood! > a.mood! ? b : a), null)
  const worst = rated.reduce<MoodDay | null>((a, b) => (!a || b.mood! < a.mood! ? b : a), null)
  const prevKeys = Array.from({ length: 7 }, (_, i) => dayKey(addDays(prevStart, i)))
  const prevAverage = average(prevKeys.flatMap((k) => (moodByDay.has(k) ? [moodByDay.get(k)!] : [])))
  const mood: MoodSummary = {
    days: moodDays,
    rated: rated.length,
    average: average(rated.map((d) => d.mood!)),
    prevAverage,
    best,
    worst: worst && best && worst.mood !== best.mood ? worst : null,
  }

  const endKey = dayKey(weekEnd)
  const insight = moodInsight(events, input.moods.filter((m) => m.day < endKey), categoryIds)

  return {
    weekStart,
    complete,
    totalMinutes: sum(thisWeek),
    prevTotalMinutes: sum(lastWeek),
    categories,
    topEvents,
    days,
    loggedDays: days.filter((d) => d.minutes > 0).length,
    busiestDay: busiest.minutes > 0 ? { date: busiest.date, minutes: busiest.minutes } : null,
    longestEvent,
    newEventNames,
    goals: goalOutcomes,
    suggestions,
    mood,
    moodInsight: insight,
  }
}

/** "+2h", "-30m", or "same" for the change from last week. */
export function formatDelta(minutes: number): string {
  if (minutes === 0) return 'same'
  return `${minutes > 0 ? '+' : '-'}${formatDuration(Math.abs(minutes))}`
}

/** Plain facts about the week, one per line, for the AI to turn into a short summary. */
export function reportFacts(report: WeeklyReport, categoryName: (id: number) => string): string[] {
  const facts: string[] = []
  const range = `${format(report.weekStart, 'MMM d')} to ${format(addDays(report.weekStart, 6), 'MMM d')}`
  facts.push(`Week: ${range}${report.complete ? '' : ' (not finished yet)'}`)
  facts.push(`Total logged: ${formatDuration(report.totalMinutes)} (last week ${formatDuration(report.prevTotalMinutes)})`)
  facts.push(`Days with something logged: ${report.loggedDays} of 7`)
  for (const c of report.categories.slice(0, 8)) {
    facts.push(`Category ${categoryName(c.id)}: ${formatDuration(c.minutes)} (last week ${formatDuration(c.prevMinutes)})`)
  }
  for (const e of report.topEvents) {
    facts.push(`Top event: ${e.name}, ${formatDuration(e.minutes)} over ${e.count} time${e.count === 1 ? '' : 's'}`)
  }
  if (report.busiestDay) facts.push(`Busiest day: ${format(report.busiestDay.date, 'EEEE')} (${formatDuration(report.busiestDay.minutes)})`)
  if (report.newEventNames.length) facts.push(`New this week: ${report.newEventNames.slice(0, 5).join(', ')}`)
  for (const o of report.goals) {
    const verdict = o.result.met ? 'met' : `missed (${Math.round(o.closeness * 100)}% of the way)`
    facts.push(`Goal ${categoryName(o.goal.category_id)} ${o.goal.kind === 'at_least' ? 'at least' : 'at most'} ${formatDuration(o.goal.minutes)} per ${o.goal.period}: ${verdict}`)
  }
  if (report.mood.average !== null) {
    facts.push(`Average mood: ${report.mood.average.toFixed(1)} of 5 over ${report.mood.rated} rated days`)
  }
  if (report.moodInsight) {
    const i = report.moodInsight
    facts.push(`Mood tends to be ${i.withAverage > i.withoutAverage ? 'higher' : 'lower'} on days with an hour or more of ${categoryName(i.categoryId)}`)
  }
  return facts.map((f) => f.slice(0, 200))
}
