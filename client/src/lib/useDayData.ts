import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays } from 'date-fns'
import { api, type TimeEvent } from '@/lib/api'
import { fetchAllEvents } from '@/lib/eventStats'
import { useOutbox } from '@/lib/outbox'
import { mergeEvents } from '@/lib/outboxLogic'

/**
 * Categories and the events for one local day (`day` = start of that day).
 * Components that call this with the same day share one request through the query cache.
 *
 * Events come from this day's own query, or from the full event list when that is newer
 * (it is kept up to date in the background, so any day works offline). Changes that haven't
 * reached the server yet are applied on top.
 */
export function useDayData(day: Date) {
  // "Local day" boundaries, sent to the server as UTC ISO strings.
  const from = day.toISOString()
  const to = addDays(day, 1).toISOString()

  const categoriesQuery = useQuery({ queryKey: ['categories'], queryFn: api.getCategories })
  const eventsQuery = useQuery({
    queryKey: ['events', from, to],
    queryFn: () => api.getEvents(from, to),
  })
  // Never fetches here (enabled: false); only reads the full list if something else loaded it.
  const allQuery = useQuery({ queryKey: ['events', 'all'], queryFn: fetchAllEvents, enabled: false })
  const outbox = useOutbox()

  const server: TimeEvent[] | undefined = useMemo(() => {
    const start = new Date(from).getTime()
    const end = new Date(to).getTime()
    const fromAll =
      allQuery.data && (!eventsQuery.data || allQuery.dataUpdatedAt > eventsQuery.dataUpdatedAt)
        ? allQuery.data.filter((e) => {
            const t = new Date(e.start_time).getTime()
            return t >= start && t < end
          })
        : undefined
    return fromAll ?? eventsQuery.data
  }, [allQuery.data, allQuery.dataUpdatedAt, eventsQuery.data, eventsQuery.dataUpdatedAt, from, to])

  const events = useMemo(
    () =>
      // The API returns newest first. Show the day in time order.
      mergeEvents(server ?? [], outbox, { from, to }).sort(
        (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
      ),
    [server, outbox, from, to],
  )

  const categories = categoriesQuery.data ?? []
  const categoryById = new Map(categories.map((c) => [c.id, c]))
  const totalMinutes = events.reduce((sum, e) => sum + e.duration, 0)

  return {
    categories,
    categoryById,
    events,
    totalMinutes,
    eventsQuery,
    /** True once we have the day's events from the server, now or earlier (even if now offline). */
    hasData: server !== undefined,
    /** Offline, and this day was never saved on this device. */
    offlineUncached: server === undefined && eventsQuery.fetchStatus === 'paused',
  }
}
