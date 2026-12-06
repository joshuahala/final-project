import type { TimeEvent } from '@/lib/api'

/**
 * The server's events for one day. There are two places they can come from: the day's own query,
 * and the full event list (saved on the device and refreshed in the background). Whichever was
 * updated more recently wins, so a day is never shown older than data we already have; if only
 * one exists, that one is used. Returns undefined if we have neither.
 */
export function pickDayEvents(args: {
  all: TimeEvent[] | undefined
  allUpdatedAt: number
  day: TimeEvent[] | undefined
  dayUpdatedAt: number
  /** Start of the day (inclusive) and of the next day (exclusive), as ISO strings. */
  from: string
  to: string
}): TimeEvent[] | undefined {
  const { all, allUpdatedAt, day, dayUpdatedAt, from, to } = args
  if (all && (!day || allUpdatedAt > dayUpdatedAt)) {
    // Compare as times: the server writes "+00:00" and the browser ".000Z", which don't sort the same.
    const start = new Date(from).getTime()
    const end = new Date(to).getTime()
    return all.filter((e) => {
      const t = new Date(e.start_time).getTime()
      return t >= start && t < end
    })
  }
  return day
}
