import { addDays, format, getDay, startOfWeek } from 'date-fns'
import type { Goal, TimeEvent } from './api.ts'
import { dayKey } from './mood.ts'
import { formatDuration } from './time.ts'

// A goal is "at least" or "at most" an amount of time in one category, per day or per week, on
// chosen weekdays (0 = Sunday ... 6 = Saturday, like Date.getDay). Everything here is pure, so the
// day and week edge cases can be tested without a browser.
//
// Rules:
// - Weeks start on Monday, like the rest of the app.
// - Time counts on the day an event started, in the device's local time.
// - Days before the goal's start date don't count. In the first (partial) week of a weekly goal the
//   target is scaled to the days that do count, so a new goal doesn't start out "behind".
// - An "at least" goal is judged against the days that are finished (today is still in progress). An
//   "at most" goal is judged through the end of today, because time already used can't come back.

export const WEEK_STARTS_ON = 1
/** Weekday numbers in the order a week is shown (Monday first). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type Status = 'met' | 'in_progress' | 'on_pace' | 'behind' | 'ok' | 'warn' | 'over' | 'rest' | 'upcoming'

/** Minutes spent in a category on each local day, keyed "yyyy-MM-dd". */
export function minutesByDay(events: TimeEvent[], categoryId: number): Map<string, number> {
  const map = new Map<string, number>()
  for (const e of events) {
    if (e.category_id !== categoryId) continue
    const key = dayKey(new Date(e.start_time))
    map.set(key, (map.get(key) ?? 0) + e.duration)
  }
  return map
}

export type DayProgress = {
  date: Date
  key: string
  /** The goal counts on this day (a chosen weekday, on or after the start date). */
  applies: boolean
  minutes: number
  when: 'past' | 'today' | 'future'
}

export function weekStartOf(date: Date): Date {
  return startOfWeek(date, { weekStartsOn: WEEK_STARTS_ON })
}

/** The seven days of the week starting at `weekStart`. */
export function daysOfWeek(goal: Goal, byDay: Map<string, number>, weekStart: Date, now: Date): DayProgress[] {
  const today = dayKey(now)
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i)
    const key = dayKey(date)
    return {
      date,
      key,
      applies: goal.days.includes(getDay(date)) && key >= goal.start_date,
      minutes: byDay.get(key) ?? 0,
      when: key < today ? 'past' : key === today ? 'today' : 'future',
    }
  })
}

/** The target of a weekly goal for a week where only `counting` of its days count. */
export function weekTarget(goal: Goal, counting: number): number {
  return Math.max(1, Math.round((goal.minutes * counting) / goal.days.length))
}

/** What one counting day is worth: the goal itself if daily, an even share of the week if weekly. */
export function dailyShare(goal: Goal): number {
  return goal.period === 'day' ? goal.minutes : Math.round(goal.minutes / goal.days.length)
}

export type Progress = {
  status: Status
  /** Minutes to reach (or stay under). 0 when the goal doesn't count right now. */
  target: number
  actual: number
  /** Where you "should be" by now, for weekly goals. null when there is no pace to show. */
  pace: number | null
  message: string
}

const fmt = formatDuration

export function currentProgress(goal: Goal, byDay: Map<string, number>, now: Date): Progress {
  const days = daysOfWeek(goal, byDay, weekStartOf(now), now)
  const upcomingStart = goal.start_date > dayKey(now)

  if (goal.period === 'day') {
    const today = days.find((d) => d.when === 'today')!
    if (!today.applies) {
      return {
        status: upcomingStart ? 'upcoming' : 'rest',
        target: 0,
        actual: today.minutes,
        pace: null,
        message: upcomingStart ? `Starts ${format(new Date(`${goal.start_date}T00:00`), 'EEE, MMM d')}` : 'No goal today',
      }
    }
    const { minutes: actual } = today
    const target = goal.minutes
    if (goal.kind === 'at_least') {
      return actual >= target
        ? { status: 'met', target, actual, pace: null, message: 'Done for today' }
        : { status: 'in_progress', target, actual, pace: null, message: `${fmt(target - actual)} to go today` }
    }
    if (actual > target) return { status: 'over', target, actual, pace: null, message: `Over by ${fmt(actual - target)} today` }
    return {
      status: actual >= target * 0.8 ? 'warn' : 'ok',
      target,
      actual,
      pace: null,
      message: `${fmt(target - actual)} left today`,
    }
  }

  const counting = days.filter((d) => d.applies)
  if (counting.length === 0) {
    return {
      status: upcomingStart ? 'upcoming' : 'rest',
      target: 0,
      actual: 0,
      pace: null,
      message: upcomingStart ? `Starts ${format(new Date(`${goal.start_date}T00:00`), 'EEE, MMM d')}` : 'No goal days this week',
    }
  }
  const target = weekTarget(goal, counting.length)
  const actual = counting.reduce((sum, d) => sum + d.minutes, 0)

  if (goal.kind === 'at_least') {
    const finished = counting.filter((d) => d.when === 'past').length
    const pace = Math.round((target * finished) / counting.length)
    if (actual >= target) return { status: 'met', target, actual, pace, message: 'Goal reached this week' }
    const remainingDays = counting.length - finished // today counts as still to come
    const perDay = remainingDays > 0 ? Math.ceil((target - actual) / remainingDays) : 0
    if (actual >= pace) {
      return {
        status: 'on_pace',
        target,
        actual,
        pace,
        message: remainingDays > 0 ? `On pace. ${fmt(target - actual)} to go` : `${fmt(target - actual)} short`,
      }
    }
    return {
      status: 'behind',
      target,
      actual,
      pace,
      message:
        remainingDays > 0
          ? `${fmt(pace - actual)} behind pace. ${fmt(perDay)} a day to catch up`
          : `${fmt(target - actual)} short`,
    }
  }

  const through = counting.filter((d) => d.when !== 'future').length
  const pace = Math.round((target * through) / counting.length)
  if (actual > target) return { status: 'over', target, actual, pace, message: `Over by ${fmt(actual - target)}` }
  return {
    status: actual > pace ? 'warn' : 'ok',
    target,
    actual,
    pace,
    message: actual > pace ? `${fmt(target - actual)} left, using it faster than pace` : `${fmt(target - actual)} left`,
  }
}

export type WeekResult = {
  weekStart: Date
  met: boolean
  actual: number
  target: number
  /** Daily goals: how many of the counting days hit the goal, out of how many counted. */
  daysMet: number
  daysTotal: number
}

const hit = (goal: Goal, actual: number, target: number) => (goal.kind === 'at_least' ? actual >= target : actual <= target)

/** How the goal went in each of the last `count` finished weeks, newest first. Weeks with no counting days are left out. */
export function pastWeeks(goal: Goal, byDay: Map<string, number>, now: Date, count: number): WeekResult[] {
  const thisWeek = weekStartOf(now)
  const results: WeekResult[] = []
  for (let i = 1; i <= count; i++) {
    const weekStart = addDays(thisWeek, -7 * i)
    const counting = daysOfWeek(goal, byDay, weekStart, now).filter((d) => d.applies)
    if (counting.length === 0) continue
    const actual = counting.reduce((sum, d) => sum + d.minutes, 0)
    if (goal.period === 'week') {
      const target = weekTarget(goal, counting.length)
      results.push({ weekStart, met: hit(goal, actual, target), actual, target, daysMet: 0, daysTotal: counting.length })
    } else {
      const daysMet = counting.filter((d) => hit(goal, d.minutes, goal.minutes)).length
      results.push({
        weekStart,
        met: daysMet === counting.length,
        actual,
        target: goal.minutes * counting.length,
        daysMet,
        daysTotal: counting.length,
      })
    }
  }
  return results
}

/** Finished weeks in a row, ending with the most recent, in which the goal was met. */
export function weeksInARow(results: WeekResult[]): number {
  const firstMiss = results.findIndex((r) => !r.met)
  return firstMiss === -1 ? results.length : firstMiss
}

/** "Every day", "Weekdays", "Weekends", or "Mon, Wed, Fri". */
export function describeDays(days: number[]): string {
  const set = new Set(days)
  if (set.size === 7) return 'Every day'
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Weekdays'
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends'
  return WEEK_ORDER.filter((d) => set.has(d))
    .map((d) => WEEKDAY_SHORT[d])
    .join(', ')
}

/** "At least 5h per week" */
export function describeAmount(goal: Goal): string {
  return `${goal.kind === 'at_least' ? 'At least' : 'At most'} ${fmt(goal.minutes)} per ${goal.period === 'day' ? 'day' : 'week'}`
}
