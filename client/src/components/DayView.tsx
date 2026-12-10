import { useState, type ReactNode } from 'react'
import { format, isToday } from 'date-fns'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MoodButton } from '@/components/MoodButton'
import { EventForm } from '@/components/EventForm'
import { OfflineNotice } from '@/components/OfflineNotice'
import { type Category } from '@/lib/api'
import { SyncBadge } from '@/components/SyncBadge'
import { eventIdentity, type ViewEvent } from '@/lib/outboxLogic'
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
  moodFromLink = false,
  actions,
}: {
  day: Date
  showSummary?: boolean
  /** When set, shown on the left with the Add event button on the right, in one row. */
  heading?: ReactNode
  /** Open the mood picker when the page was opened from the evening reminder (?mood=1). */
  moodFromLink?: boolean
  /** Extra buttons shown in the same row as Add event and Mood (e.g. "Log with AI"). */
  actions?: ReactNode
}) {
  const [formOpen, setFormOpen] = useState(false)
  // The event being edited as it was when the form opened. The form itself gets the live version
  // (looked up below), because a sync can replace a pending event with the server's copy, with a
  // different id, while the form is open.
  const [opened, setOpened] = useState<ViewEvent | null>(null)
  const [defaultStart, setDefaultStart] = useState(() => nowRounded())

  const { categories, categoryById, events, totalMinutes, eventsQuery, hasData, offlineUncached } = useDayData(day)

  const editing = opened ? (events.find((e) => eventIdentity(e) === eventIdentity(opened)) ?? opened) : null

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
    setOpened(null)
    setDefaultStart(suggestedStart())
    setFormOpen(true)
  }

  function openEdit(event: ViewEvent) {
    setOpened(event)
    setFormOpen(true)
  }

  return (
    <div className="space-y-6">
      {showSummary && <DaySummary events={events} categoryById={categoryById} totalMinutes={totalMinutes} />}

      {heading ? (
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">{heading}</div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <MoodButton day={day} openFromLink={moodFromLink} />
            <Button onClick={openNew} disabled={categories.length === 0}>
              <Plus /> Add event
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Button onClick={openNew} disabled={categories.length === 0} className="flex-1 sm:flex-none">
            <Plus /> Add event
          </Button>
          {actions}
          <MoodButton day={day} openFromLink={moodFromLink} />
        </div>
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
