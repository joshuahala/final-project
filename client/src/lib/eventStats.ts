import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from 'date-fns'
import { api, type TimeEvent } from '@/lib/api'
import { useOutbox } from '@/lib/outbox'
import { mergeEvents } from '@/lib/outboxLogic'

/** Events with the same name (ignoring case and surrounding spaces) count as one. */
export function eventKey(description: string): string {
  return description.trim().toLowerCase()
}

export function fetchAllEvents() {
  return api.getEvents('1970-01-01T00:00:00Z', '2100-01-01T00:00:00Z')
}

/**
 * Every event ever recorded, including changes made on this device that haven't synced yet.
 * Kept on the device, so it also works offline.
 */
export function useAllEvents() {
  const query = useQuery({ queryKey: ['events', 'all'], queryFn: fetchAllEvents })
  const outbox = useOutbox()
  const data = useMemo(
    () => (query.data ? mergeEvents(query.data, outbox) : undefined),
    [query.data, outbox],
  )
  return {
    data,
    isLoading: query.isLoading,
    // A failed refresh isn't an error while we still have saved data to show.
    error: data ? null : query.error,
    /** Offline and nothing saved on this device yet. */
    unavailableOffline: !data && query.fetchStatus === 'paused',
  }
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: api.getCategories })
}

/** The category used most often by events with this name. */
export function dominantCategoryId(events: TimeEvent[]): number | undefined {
  const counts = new Map<number, number>()
  for (const e of events) counts.set(e.category_id, (counts.get(e.category_id) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Map of event key -> its most common category id. */
export function categoryByEventKey(events: TimeEvent[]): Map<string, number> {
  const groups = new Map<string, TimeEvent[]>()
  for (const e of events) {
    const key = eventKey(e.description)
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  const result = new Map<string, number>()
  for (const [key, list] of groups) {
    const id = dominantCategoryId(list)
    if (id !== undefined) result.set(key, id)
  }
  return result
}

export type EventName = { key: string; name: string; count: number; totalMinutes: number }

/** One entry per unique event name, sorted alphabetically. */
export function uniqueEventNames(events: TimeEvent[]): EventName[] {
  const map = new Map<string, EventName & { variants: Map<string, number> }>()
  for (const e of events) {
    const key = eventKey(e.description)
    let entry = map.get(key)
    if (!entry) {
      entry = { key, name: '', count: 0, totalMinutes: 0, variants: new Map() }
      map.set(key, entry)
    }
    entry.count++
    entry.totalMinutes += e.duration
    const name = e.description.trim()
    entry.variants.set(name, (entry.variants.get(name) ?? 0) + 1)
  }
  return [...map.values()]
    .map(({ variants, ...rest }) => ({
      ...rest,
      // Show the spelling used most often
      name: [...variants.entries()].sort((a, b) => b[1] - a[1])[0][0],
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type EventSummary = {
  name: string
  count: number
  totalMinutes: number
  avgMinutes: number
  /** Minutes spent on each day of the current week (Monday first). */
  week: { day: Date; minutes: number }[]
  /** Total minutes spent during the previous week. */
  prevWeekMinutes: number
  /** Part of the day with the most time spent on this event. */
  favoriteTimeOfDay: string
  /** Consecutive days with this event, ending today or yesterday (0 if broken). */
  currentStreak: number
  longestStreak: number
  /** 1-based rank by total time among all events, and how many events there are. */
  rank: number
  rankOf: number
}

function streaks(dayKeys: string[], now: Date): { current: number; longest: number } {
  const days = [...new Set(dayKeys)].sort() // yyyy-MM-dd sorts chronologically
  let longest = 0
  let run = 0
  let prev: Date | null = null
  for (const key of days) {
    const d = parseISO(key)
    run = prev && differenceInCalendarDays(d, prev) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = d
  }
  // `run` is now the streak ending on the last day; it's current only if that's today or yesterday
  const current = prev && differenceInCalendarDays(now, prev) <= 1 ? run : 0
  return { current, longest }
}

const TIMES_OF_DAY = [
  { label: 'Morning', from: 5, to: 12 },
  { label: 'Afternoon', from: 12, to: 17 },
  { label: 'Evening', from: 17, to: 21 },
  { label: 'Night', from: 21, to: 29 }, // 9pm–5am (hours before 5 are shifted by 24)
]

function favoriteTimeOfDay(events: TimeEvent[]): string {
  const totals = new Map<string, number>()
  for (const e of events) {
    let hour = new Date(e.start_time).getHours()
    if (hour < 5) hour += 24
    const slot = TIMES_OF_DAY.find((t) => hour >= t.from && hour < t.to)!
    totals.set(slot.label, (totals.get(slot.label) ?? 0) + e.duration)
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

export function summarizeEvent(events: TimeEvent[], key: string, now = new Date()): EventSummary | null {
  const matches = events.filter((e) => eventKey(e.description) === key)
  if (matches.length === 0) return null

  const streak = streaks(matches.map((e) => format(new Date(e.start_time), 'yyyy-MM-dd')), new Date()) // real today, not the week being viewed
  const ranked = uniqueEventNames(events).sort((a, b) => b.totalMinutes - a.totalMinutes)
  const totalMinutes = matches.reduce((sum, e) => sum + e.duration, 0)
  const weekStart = startOfWeek(now, { weekStartsOn: 1 })
  const week = Array.from({ length: 7 }, (_, i) => ({ day: addDays(weekStart, i), minutes: 0 }))
  const weekEnd = addDays(weekStart, 7)
  const prevWeekStart = addDays(weekStart, -7)
  let prevWeekMinutes = 0
  for (const e of matches) {
    const start = new Date(e.start_time)
    if (start >= prevWeekStart && start < weekStart) prevWeekMinutes += e.duration
    if (start >= weekStart && start < weekEnd) {
      const index = Math.floor((start.getTime() - weekStart.getTime()) / 86400000)
      // Guard against DST making a day 23/25 hours long
      const slot = week.findIndex((w) => start >= w.day && start < addDays(w.day, 1))
      week[slot >= 0 ? slot : Math.min(index, 6)].minutes += e.duration
    }
  }

  return {
    name: matches[0].description.trim(),
    count: matches.length,
    totalMinutes,
    avgMinutes: Math.round(totalMinutes / matches.length),
    week,
    prevWeekMinutes,
    favoriteTimeOfDay: favoriteTimeOfDay(matches),
    currentStreak: streak.current,
    longestStreak: streak.longest,
    rank: ranked.findIndex((n) => n.key === key) + 1,
    rankOf: ranked.length,
  }
}

/** Minutes spent per day on events with this name, keyed by "yyyy-MM-dd" (local time). */
export function dailyMinutes(events: TimeEvent[], key: string): Map<string, number> {
  const map = new Map<string, number>()
  for (const e of events) {
    if (eventKey(e.description) !== key) continue
    const day = format(new Date(e.start_time), 'yyyy-MM-dd')
    map.set(day, (map.get(day) ?? 0) + e.duration)
  }
  return map
}
