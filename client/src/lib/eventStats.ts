import { useQuery } from '@tanstack/react-query'
import { addDays, format, startOfWeek } from 'date-fns'
import { api, type TimeEvent } from '@/lib/api'

/** Events with the same name (ignoring case and surrounding spaces) count as one. */
export function eventKey(description: string): string {
  return description.trim().toLowerCase()
}

/** Every event ever recorded. */
export function useAllEvents() {
  return useQuery({
    queryKey: ['events', 'all'],
    queryFn: () => api.getEvents('1970-01-01T00:00:00Z', '2100-01-01T00:00:00Z'),
  })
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
}

export function summarizeEvent(events: TimeEvent[], key: string, now = new Date()): EventSummary | null {
  const matches = events.filter((e) => eventKey(e.description) === key)
  if (matches.length === 0) return null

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
