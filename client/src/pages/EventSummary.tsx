import { Link, useParams } from 'react-router-dom'
import { format, isSameDay } from 'date-fns'
import { ChevronLeft } from 'lucide-react'
import { dominantCategoryId, eventKey, summarizeEvent, useAllEvents, useCategories } from '@/lib/eventStats'
import { categoryStyle } from '@/lib/categories'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-sm text-muted-foreground">{label}</div>
    </div>
  )
}

export default function EventSummary() {
  const { name = '' } = useParams()
  const { data, isLoading, error } = useAllEvents()
  const { data: categories = [] } = useCategories()
  const key = name.trim().toLowerCase()
  const summary = data ? summarizeEvent(data, key) : null
  const category = data
    ? categories.find((c) => c.id === dominantCategoryId(data.filter((e) => eventKey(e.description) === key)))
    : undefined
  const style = categoryStyle(category?.color)
  const max = summary ? Math.max(...summary.week.map((d) => d.minutes), 1) : 1

  return (
    <div className="space-y-6">
      <div>
        <Link to="/reports/events" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> All events
        </Link>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <span className={cn('size-3 shrink-0 rounded-full', style.dot)} />
          <span className="truncate">{summary?.name ?? name}</span>
        </h1>
        {category && (
          <span className={cn('mt-1 inline-block rounded-full px-2 py-0.5 text-xs', style.chip)}>
            {category.description}
          </span>
        )}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {data && !summary && <p className="text-sm text-muted-foreground">No events found with this name.</p>}

      {summary && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Total time" value={formatDuration(summary.totalMinutes)} />
            <Stat label="Average" value={formatDuration(summary.avgMinutes)} />
            <Stat label="Times completed" value={summary.count} />
          </div>

          <div className="rounded-lg border p-4">
            <h2 className="mb-4 text-sm font-medium">This week</h2>
            <div className="flex h-40 items-end gap-2">
              {summary.week.map(({ day, minutes }) => (
                <div key={day.toISOString()} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-xs text-muted-foreground">{minutes > 0 ? formatDuration(minutes) : ''}</span>
                  <div
                    className={cn('w-full rounded-t', style.dot)}
                    style={{ height: `${(minutes / max) * 100}%`, minHeight: minutes > 0 ? 4 : 0 }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              {summary.week.map(({ day }) => (
                <div
                  key={day.toISOString()}
                  className={cn(
                    'flex-1 text-center text-xs text-muted-foreground',
                    isSameDay(day, new Date()) && 'font-semibold text-foreground',
                  )}
                >
                  {format(day, 'EEE')}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
