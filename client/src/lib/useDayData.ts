import { useQuery } from '@tanstack/react-query'
import { addDays } from 'date-fns'
import { api } from '@/lib/api'

/**
 * Categories and the events for one local day (`day` = start of that day).
 * Components that call this with the same day share one request through the query cache.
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

  const categories = categoriesQuery.data ?? []
  const categoryById = new Map(categories.map((c) => [c.id, c]))
  // The API returns newest first. Show the day in time order.
  const events = [...(eventsQuery.data ?? [])].sort((a, b) => a.start_time.localeCompare(b.start_time))
  const totalMinutes = events.reduce((sum, e) => sum + e.duration, 0)

  return { categories, categoryById, events, totalMinutes, eventsQuery }
}
