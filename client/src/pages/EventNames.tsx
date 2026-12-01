import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { categoryByEventKey, uniqueEventNames, useAllEvents, useCategories } from '@/lib/eventStats'
import { categoryStyle } from '@/lib/categories'
import { formatDuration } from '@/lib/time'

export default function EventNames() {
  const { data, isLoading, error } = useAllEvents()
  const { data: categories = [] } = useCategories()
  const categoryOf = data ? categoryByEventKey(data) : new Map<string, number>()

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
      {data && data.length === 0 && <p className="text-sm text-muted-foreground">No events yet.</p>}

      {data && data.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {uniqueEventNames(data).map((e) => {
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
