import type { ReactNode } from 'react'
import type { Category } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { useDayData } from '@/lib/useDayData'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

/**
 * One row per category: label, time, percent, and a bar showing its share. Biggest first.
 * `extra` can add a note after the time (the weekly report uses it for "+1h vs last week").
 */
export function CategoryRows({
  minutes,
  categoryById,
  extra,
}: {
  minutes: Map<number, number>
  categoryById: Map<number, Category>
  extra?: (categoryId: number) => ReactNode
}) {
  const total = [...minutes.values()].reduce((a, b) => a + b, 0)
  const rows = [...minutes.entries()].filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1])
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(([id, m]) => {
        const category = categoryById.get(id)
        const style = categoryStyle(category?.color)
        const percent = Math.round((m / total) * 100)
        return (
          <li key={id} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn('size-2.5 shrink-0 rounded-full', style.dot)} />
                <span className="truncate">{category?.description ?? 'Unknown'}</span>
              </span>
              <span className="shrink-0 text-muted-foreground">
                {formatDuration(m)} · {percent}%{extra?.(id)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={cn('h-full rounded-full', style.dot)} style={{ width: `${percent}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** One row per category for the day: label, time, percent, and a bar showing its share. */
export function CategoryBreakdown({ day, className }: { day: Date; className?: string }) {
  const { categoryById, events, totalMinutes, eventsQuery, hasData, offlineUncached } = useDayData(day)

  const byCategory = new Map<number, number>()
  for (const e of events) byCategory.set(e.category_id, (byCategory.get(e.category_id) ?? 0) + e.duration)

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div>
        <h2 className="text-sm font-medium">By category</h2>
        {totalMinutes > 0 && (
          <p className="text-sm text-muted-foreground">Total logged: {formatDuration(totalMinutes)}</p>
        )}
      </div>

      {!hasData && events.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {offlineUncached ? 'Not available offline' : eventsQuery.isError ? 'Unavailable' : 'Loading...'}
        </p>
      ) : byCategory.size === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing logged for this day.</p>
      ) : (
        <CategoryRows minutes={byCategory} categoryById={categoryById} />
      )}
    </div>
  )
}
