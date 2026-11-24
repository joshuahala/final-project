import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, isToday, startOfDay } from 'date-fns'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EventForm } from '@/components/EventForm'
import { api, type Category, type TimeEvent } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { formatDuration, nowRounded } from '@/lib/time'
import { cn } from '@/lib/utils'

export default function Today() {
  const [day, setDay] = useState(() => startOfDay(new Date()))
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<TimeEvent | null>(null)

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

  // Suggest starting where the last event ended. Otherwise use the current time (today) or 9:00.
  function suggestedStart(): Date {
    const last = events.at(-1)
    if (last) return new Date(last.end_time)
    if (isToday(day)) return nowRounded()
    const d = new Date(day)
    d.setHours(9, 0, 0, 0)
    return d
  }

  const [defaultStart, setDefaultStart] = useState(() => nowRounded())

  function openNew() {
    setEditing(null)
    setDefaultStart(suggestedStart())
    setFormOpen(true)
  }

  function openEdit(event: TimeEvent) {
    setEditing(event)
    setFormOpen(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">{isToday(day) ? 'Today' : format(day, 'EEEE')}</h1>
          <p className="text-sm text-muted-foreground">{format(day, 'EEE, MMM d, yyyy')}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" disabled={isToday(day)} onClick={() => setDay(startOfDay(new Date()))}>
            Today
          </Button>
          <Button variant="outline" size="icon" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>

      <DaySummary events={events} categoryById={categoryById} totalMinutes={totalMinutes} />

      <Button onClick={openNew} disabled={categories.length === 0} className="w-full sm:w-auto">
        <Plus /> Add event
      </Button>

      {eventsQuery.isPending ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : eventsQuery.isError ? (
        <div className="rounded-lg border border-destructive/30 p-4 text-sm">
          <p className="text-destructive">Couldn't reach the server. {eventsQuery.error.message}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => eventsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : events.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nothing logged yet. What have you done {isToday(day) ? 'today' : 'this day'}?
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {events.map((e) => {
            const category = categoryById.get(e.category_id)
            const style = categoryStyle(category?.color)
            return (
              <li key={e.id}>
                <button
                  onClick={() => openEdit(e)}
                  className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/50"
                >
                  <span className={cn('size-2.5 shrink-0 rounded-full', style.dot)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{e.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(e.start_time), 'h:mm a')} - {format(new Date(e.end_time), 'h:mm a')}
                      {' · '}
                      {category?.description ?? 'Unknown'}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm text-muted-foreground">{formatDuration(e.duration)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <EventForm
        open={formOpen}
        onOpenChange={setFormOpen}
        categories={categories}
        event={editing}
        defaultStart={defaultStart}
      />
    </div>
  )
}

function DaySummary({
  events,
  categoryById,
  totalMinutes,
}: {
  events: TimeEvent[]
  categoryById: Map<number, Category>
  totalMinutes: number
}) {
  if (totalMinutes === 0) return null

  const byCategory = new Map<number, number>()
  for (const e of events) byCategory.set(e.category_id, (byCategory.get(e.category_id) ?? 0) + e.duration)

  return (
    <div className="space-y-2">
      <p className="text-sm">
        Total logged: <span className="font-medium">{formatDuration(totalMinutes)}</span>
      </p>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
        {[...byCategory.entries()].map(([id, minutes]) => {
          const category = categoryById.get(id)
          const color = category?.color
          return (
            <div
              key={id}
              title={`${category?.description ?? 'Unknown'}: ${formatDuration(minutes)}`}
              className={categoryStyle(color).dot}
              style={{ width: `${(minutes / totalMinutes) * 100}%` }}
            />
          )
        })}
      </div>
    </div>
  )
}
