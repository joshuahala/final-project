import { OfflineNotice } from '@/components/OfflineNotice'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { categoryByEventKey, uniqueEventNames, useAllEvents, useCategories } from '@/lib/eventStats'
import { categoryStyle } from '@/lib/categories'
import { formatDuration } from '@/lib/time'

export default function EventNames() {
  const { data, isLoading, error, unavailableOffline } = useAllEvents()
  const { data: categories = [] } = useCategories()
  const categoryOf = data ? categoryByEventKey(data) : new Map<string, number>()
  const [sortKey, setSortKey] = useState<'name' | 'time'>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  function toggleSort(k: 'name' | 'time') {
    if (k === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(k)
      // Names start A→Z; time starts with the most first
      setSortDir(k === 'name' ? 'asc' : 'desc')
    }
  }

  const sortedNames = data
    ? uniqueEventNames(data).sort((a, b) => {
        const cmp = sortKey === 'name' ? a.name.localeCompare(b.name) : a.totalMinutes - b.totalMinutes
        return sortDir === 'asc' ? cmp : -cmp
      })
    : []

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Event Summary</h1>
        <p className="text-sm text-muted-foreground">Pick an event to see its summary.</p>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {unavailableOffline && <OfflineNotice />}
      {data && data.length === 0 && <p className="text-sm text-muted-foreground">
          No events yet. Log your first one on the <Link to="/" className="underline underline-offset-2">Today tab</Link>, and every activity will get its own page here with streaks and a heatmap.
        </p>}

      {data && data.length > 0 && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Sort by</span>
          {(['name', 'time'] as const).map((k) => {
            const active = sortKey === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => toggleSort(k)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 transition hover:bg-muted',
                  active && 'bg-muted font-medium',
                )}
              >
                {k === 'name' ? 'Name' : 'Total time'}
                {active && (sortDir === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />)}
              </button>
            )
          })}
        </div>
      )}

      {data && data.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {sortedNames.map((e) => {
            const category = categories.find((c) => c.id === categoryOf.get(e.key))
            const style = categoryStyle(category?.color)
            return (
            <li key={e.key}>
              <Link
                to={`/reports/events/${encodeURIComponent(e.key)}`}
                className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-muted"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`size-2.5 shrink-0 rounded-full ${style.dot}`} />
                  <span className="truncate font-medium">{e.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                  {e.count}× · {formatDuration(e.totalMinutes)}
                  <ChevronRight className="size-4" />
                </span>
              </Link>
            </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
