import { useMemo, useState } from 'react'
import { addDays, format, isSameDay, startOfWeek } from 'date-fns'
import { Button } from '@/components/ui/button'
import type { Category } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

const NO_DAYS: ChartDay[] = []

export type ChartDay = { date: Date; total: number; byCategory: Map<number, number> }

/** The seven days (Monday first) from a list of events, matching by date range so DST days land correctly. */
function bucketDays(weekKey: string, events: { start_time: string; duration: number; category_id: number }[]): ChartDay[] {
  const start = new Date(`${weekKey}T00:00:00`)
  const days: ChartDay[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), total: 0, byCategory: new Map<number, number>() }))
  const end = addDays(start, 7)
  for (const e of events) {
    const t = new Date(e.start_time)
    if (t < start || t >= end) continue
    const slot = days.find((d) => t >= d.date && t < addDays(d.date, 1))
    if (!slot) continue
    slot.total += e.duration
    slot.byCategory.set(e.category_id, (slot.byCategory.get(e.category_id) ?? 0) + e.duration)
  }
  return days
}

/** Stacked bar chart of the selected day's week (Monday first): time per category for each day. */
export function WeekChart({
  day,
  className,
  title = 'This week by category',
  markDay = true,
}: {
  day: Date
  className?: string
  title?: string
  /** Bold the weekday label of `day`. */
  markDay?: boolean
}) {
  const { data: events, isLoading, unavailableOffline } = useAllEvents()
  const categories = useCategories().data
  const weekStart = startOfWeek(day, { weekStartsOn: 1 })
  const weekKey = format(weekStart, 'yyyy-MM-dd')
  const days = useMemo(() => bucketDays(weekKey, events ?? []), [events, weekKey])

  return (
    <WeekBars
      days={events ? days : null}
      status={unavailableOffline ? 'Not available offline' : isLoading ? 'Loading...' : 'Unavailable'}
      categoryById={new Map((categories ?? []).map((c) => [c.id, c]))}
      weekStart={weekStart}
      day={day}
      className={className}
      title={title}
      markDay={markDay}
    />
  )
}

/** The same chart for a friend: built from per-day category minutes, which carry no event names. */
export function FriendWeekChart({
  rows,
  categories,
  weekStart,
  className,
}: {
  rows: { category_id: number; day: string; minutes: number }[]
  categories: Category[]
  weekStart: Date
  className?: string
}) {
  const days = useMemo(() => {
    const start = startOfWeek(weekStart, { weekStartsOn: 1 })
    const list: ChartDay[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), total: 0, byCategory: new Map() }))
    for (const r of rows) {
      const slot = list.find((d) => format(d.date, 'yyyy-MM-dd') === r.day)
      if (!slot) continue
      slot.total += r.minutes
      slot.byCategory.set(r.category_id, (slot.byCategory.get(r.category_id) ?? 0) + r.minutes)
    }
    return list
  }, [rows, weekStart])
  return (
    <WeekBars
      days={days}
      status=""
      categoryById={new Map(categories.map((c) => [c.id, c]))}
      weekStart={startOfWeek(weekStart, { weekStartsOn: 1 })}
      day={weekStart}
      className={className}
      title="By day"
      markDay={false}
    />
  )
}

function WeekBars({
  days: allDays,
  status,
  categoryById,
  weekStart,
  day,
  className,
  title,
  markDay,
}: {
  /** null while the data isn't available; `status` says why */
  days: ChartDay[] | null
  status: string
  categoryById: Map<number, Category>
  weekStart: Date
  day: Date
  className?: string
  title: string
  markDay: boolean
}) {
  // Hovering a bar previews a category; clicking a legend name pins it. Everything else is dimmed.
  const [hoveredId, setHoveredId] = useState<number | null>(null)
  const [pinnedId, setPinnedId] = useState<number | null>(null)
  const activeId = hoveredId ?? pinnedId
  const dim = (id: number) => (activeId !== null && activeId !== id ? 'opacity-25' : '')
  const [mode, setMode] = useState<'stacked' | 'grouped'>('stacked')

  const events = allDays
  const days = allDays ?? NO_DAYS
  const { max, maxCell, categoryIds } = useMemo(() => {
    const totals = new Map<number, number>()
    for (const d of days) for (const [id, m] of d.byCategory) totals.set(id, (totals.get(id) ?? 0) + m)
    return {
      max: Math.max(0, ...days.map((d) => d.total)),
      maxCell: Math.max(0, ...days.flatMap((d) => [...d.byCategory.values()])),
      categoryIds: [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id),
    }
  }, [days])

  const rangeLabel = `${format(weekStart, 'MMM d')} – ${format(addDays(weekStart, 6), 'MMM d')}`

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="text-sm text-muted-foreground">{rangeLabel}</p>
        </div>
        <div className="flex gap-1">
          <Button size="xs" variant={mode === 'stacked' ? 'secondary' : 'ghost'} onClick={() => setMode('stacked')}>
            Stacked
          </Button>
          <Button size="xs" variant={mode === 'grouped' ? 'secondary' : 'ghost'} onClick={() => setMode('grouped')}>
            Separate bars
          </Button>
        </div>
      </div>

      {!events ? (
        <p className="text-sm text-muted-foreground">
          {status}
        </p>
      ) : max === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing logged this week.</p>
      ) : (
        <>
          <div className="flex h-48 items-end gap-2">
            {days.map((d) => (
              <div key={d.date.toISOString()} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1">
                {mode === 'stacked' && (
                  <span className="text-xs text-muted-foreground">{d.total > 0 ? formatDuration(d.total) : ''}</span>
                )}
                {mode === 'stacked' ? (
                  <div className="flex w-full flex-1 flex-col justify-end">
                    <div
                      className="flex w-full flex-col-reverse overflow-hidden rounded-t-sm"
                      style={{ height: `${(d.total / max) * 100}%` }}
                    >
                      {categoryIds
                        .filter((id) => d.byCategory.has(id))
                        .map((id) => {
                          const minutes = d.byCategory.get(id)!
                          return (
                            <div
                              key={id}
                              className={cn('transition-opacity', categoryStyle(categoryById.get(id)?.color).dot, dim(id))}
                              style={{ height: `${(minutes / d.total) * 100}%` }}
                              onMouseEnter={() => setHoveredId(id)}
                              onMouseLeave={() => setHoveredId(null)}
                              title={`${categoryById.get(id)?.description ?? 'Unknown'}: ${formatDuration(minutes)}`}
                            />
                          )
                        })}
                    </div>
                  </div>
                ) : (
                  <div className="flex w-full flex-1 items-end justify-center gap-px">
                    {categoryIds
                      .filter((id) => d.byCategory.has(id))
                      .map((id) => {
                        const minutes = d.byCategory.get(id)!
                        return (
                          <div
                            key={id}
                            className={cn('max-w-4 min-w-0.5 flex-1 rounded-t-sm transition-opacity', categoryStyle(categoryById.get(id)?.color).dot, dim(id))}
                            style={{ height: `${(minutes / maxCell) * 100}%` }}
                            onMouseEnter={() => setHoveredId(id)}
                            onMouseLeave={() => setHoveredId(null)}
                            title={`${categoryById.get(id)?.description ?? 'Unknown'}: ${formatDuration(minutes)}`}
                          />
                        )
                      })}
                  </div>
                )}
                <span
                  className={cn(
                    'text-xs',
                    markDay && isSameDay(d.date, day) ? 'font-semibold text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {format(d.date, 'EEE')}
                </span>
              </div>
            ))}
          </div>

          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {categoryIds.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={pinnedId === id}
                  onClick={() => setPinnedId(pinnedId === id ? null : id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded px-1 transition-opacity hover:bg-muted',
                    pinnedId === id && 'font-semibold',
                    dim(id),
                  )}
                >
                  <span className={cn('size-2.5 rounded-full', categoryStyle(categoryById.get(id)?.color).dot)} />
                  {categoryById.get(id)?.description ?? 'Unknown'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
