import { useState, type ReactNode } from 'react'
import { format, isToday } from 'date-fns'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EventForm } from '@/components/EventForm'
import { OfflineNotice } from '@/components/OfflineNotice'
import { type Category } from '@/lib/api'
import { type ViewEvent } from '@/lib/outboxLogic'
import { categoryStyle } from '@/lib/categories'
import { formatDuration, nowRounded } from '@/lib/time'
import { useDayData } from '@/lib/useDayData'
import { cn } from '@/lib/utils'

/**
 * Everything for one day: total and category bar, add button, event list, and the add/edit form.
 * `day` must be the start of a local day.
 */
export function DayView({
  day,
  showSummary = true,
  heading,
}: {
  day: Date
  showSummary?: boolean
  /** When set, shown on the left with the Add event button on the right, in one row. */
  heading?: ReactNode
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ViewEvent | null>(null)
  const [defaultStart, setDefaultStart] = useState(() => nowRounded())

  const { categories, categoryById, events, totalMinutes, eventsQuery, hasData, offlineUncached } = useDayData(day)

  // Suggest starting where the last event ended. Otherwise the current time (today) or 9:00.
  function suggestedStart(): Date {
    const last = events.at(-1)
    if (last) return new Date(last.end_time)
    if (isToday(day)) return nowRounded()
    const d = new Date(day)
    d.setHours(9, 0, 0, 0)
    return d
  }

  function openNew() {
    setEditing(null)
    setDefaultStart(suggestedStart())
    setFormOpen(true)
  }

  function openEdit(event: ViewEvent) {
    setEditing(event)
    setFormOpen(true)
  }

  return (
    <div className="space-y-6">
      {showSummary && <DaySummary events={events} categoryById={categoryById} totalMinutes={totalMinutes} />}

      {heading ? (
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">{heading}</div>
          <Button onClick={openNew} disabled={categories.length === 0} className="shrink-0">
            <Plus /> Add event
          </Button>
        </div>
      ) : (
        <Button onClick={openNew} disabled={categories.length === 0} className="w-full sm:w-auto">
          <Plus /> Add event
        </Button>
      )}

      {offlineUncached && <OfflineNotice what="This day" />}
      {!hasData && events.length === 0 ? (
        offlineUncached ? null : eventsQuery.isError ? (
          <div className="rounded-lg border border-destructive/30 p-4 text-sm">
            <p className="text-destructive">Couldn't reach the server. {eventsQuery.error.message}</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => eventsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Loading...</p>
        )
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
                    <p className="flex items-center gap-1.5 font-medium">
                      <span className="truncate">{e.description}</span>
                      <SyncBadge event={e} />
                      {e.source === 'ai' && (
                        <span title="Added from an AI suggestion" className="shrink-0 rounded bg-muted px-1 text-[10px] font-normal text-muted-foreground">
                          AI
                        </span>
                      )}
                    </p>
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

/** Marks an event that hasn't reached the server yet, or that the server refused. */
export function SyncBadge({ event }: { event: ViewEvent }) {
  if (event.syncState === 'synced') return null
  const failed = event.syncState === 'failed'
  return (
    <span
      title={failed ? event.syncError : 'Saved on this device, waiting to sync'}
      className={cn(
        'shrink-0 rounded px-1 text-[10px] font-normal',
        failed ? 'bg-destructive/10 text-destructive' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
      )}
    >
      {failed ? 'Not saved' : 'Not synced'}
    </span>
  )
}

function DaySummary({
  events,
  categoryById,
  totalMinutes,
}: {
  events: ViewEvent[]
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
          return (
            <div
              key={id}
              title={`${category?.description ?? 'Unknown'}: ${formatDuration(minutes)}`}
              className={categoryStyle(category?.color).dot}
              style={{ width: `${(minutes / totalMinutes) * 100}%` }}
            />
          )
        })}
      </div>
    </div>
  )
}
