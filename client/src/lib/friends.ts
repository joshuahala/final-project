import { addDays } from 'date-fns'
import type { FriendGoal } from './api.ts'
import { weekStartOf } from './goals.ts'
import { dayKey } from './mood.ts'

// A friend's digest is worked out here from the per-day category minutes the server returns
// (never event names). Their goals arrive already judged (a fill amount and met or not), so the
// amounts never reach this device. Pure, so it can be tested without a browser.

export type DigestRow = { category_id: number; day: string; minutes: number }

export type FriendDigest = {
  weekStart: Date
  complete: boolean
  totalMinutes: number
  prevTotalMinutes: number
  loggedDays: number
  /** Biggest first; categories with no time this week or last are left out. */
  categories: { id: number; minutes: number; prevMinutes: number }[]
}

export function buildFriendDigest(input: { rows: DigestRow[]; weekStart: Date; now: Date }): FriendDigest {
  const weekStart = weekStartOf(input.weekStart)
  const thisKeys = new Set(Array.from({ length: 7 }, (_, i) => dayKey(addDays(weekStart, i))))
  const prevKeys = new Set(Array.from({ length: 7 }, (_, i) => dayKey(addDays(weekStart, i - 7))))

  const totals = new Map<number, { id: number; minutes: number; prevMinutes: number }>()
  const perDay = new Set<string>()
  let totalMinutes = 0
  let prevTotalMinutes = 0
  for (const r of input.rows) {
    const mine = thisKeys.has(r.day)
    if (!mine && !prevKeys.has(r.day)) continue
    const entry = totals.get(r.category_id) ?? { id: r.category_id, minutes: 0, prevMinutes: 0 }
    if (mine) {
      entry.minutes += r.minutes
      totalMinutes += r.minutes
      if (r.minutes > 0) perDay.add(r.day)
    } else {
      entry.prevMinutes += r.minutes
      prevTotalMinutes += r.minutes
    }
    totals.set(r.category_id, entry)
  }

  return {
    weekStart,
    complete: input.now >= addDays(weekStart, 7),
    totalMinutes,
    prevTotalMinutes,
    loggedDays: perDay.size,
    categories: [...totals.values()]
      .filter((c) => c.minutes > 0 || c.prevMinutes > 0)
      .sort((a, b) => b.minutes - a.minutes || b.prevMinutes - a.prevMinutes),
  }
}

/** One friendly line about how the friend's goals are going, or null when they have none to judge. */
export function goalMessage(goals: FriendGoal[], complete: boolean): string | null {
  if (goals.length === 0) return null
  const met = goals.filter((g) => g.met).length
  if (met === goals.length) {
    if (complete) return 'Your friend met all of their goals this week!'
    return goals.some((g) => g.scope === 'today') ? 'Your friend has met their goals today!' : 'Your friend has met their goals this week so far!'
  }
  if (complete) return met === 0 ? "Your friend didn't reach their goals this week." : `Your friend met ${met} of ${goals.length} goals this week.`
  return 'Your friend is still working on their goals.'
}
