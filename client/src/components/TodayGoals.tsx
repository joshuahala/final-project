import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, Target } from 'lucide-react'
import { GoalBar } from '@/components/GoalBar'
import { categoryStyle } from '@/lib/categories'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import { STATUS_TEXT } from '@/lib/goalColors'
import { currentProgress, minutesByDay, type Status } from '@/lib/goals'
import { formatDuration } from '@/lib/time'
import { useGoals, useNow } from '@/lib/useGoals'
import { cn } from '@/lib/utils'

/** Goals still to work on come first, goals already done are last. */
const ORDER: Record<Status, number> = {
  behind: 0,
  in_progress: 1,
  over: 2,
  warn: 3,
  on_pace: 4,
  ok: 5,
  met: 6,
  rest: 7,
  upcoming: 7,
}

/**
 * Today's goals: what is left to do, with the progress so far. Only goals that count today are
 * listed. Uses every saved event (including changes not synced yet), so it moves as you log.
 */
export function TodayGoals() {
  const goals = useGoals()
  const { data: categories = [] } = useCategories()
  const events = useAllEvents()
  const now = useNow()
  const [collapsed, setCollapsed] = useState(true) // always starts closed

  // Closed again whenever you come back to the app, not only when you navigate to this page.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setCollapsed(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const items = (goals.data ?? [])
    .map((goal) => ({
      goal,
      category: categories.find((c) => c.id === goal.category_id),
      progress: currentProgress(goal, minutesByDay(events.data ?? [], goal.category_id), now),
    }))
    .filter((i) => i.progress.status !== 'rest' && i.progress.status !== 'upcoming')
    .sort((a, b) => ORDER[a.progress.status] - ORDER[b.progress.status])

  if (items.length === 0) return null

  const toggle = () => setCollapsed((c) => !c)

  const done = items.filter((i) => ['met', 'ok', 'on_pace'].includes(i.progress.status)).length

  return (
    <section className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-medium"
        >
          <Target className="size-4 shrink-0 text-muted-foreground" /> Goals today
          <span className="truncate font-normal text-muted-foreground">
            · {done} of {items.length} on track
          </span>
          <ChevronDown className={cn('ml-auto size-4 shrink-0 text-muted-foreground transition-transform', collapsed && '-rotate-90')} />
        </button>
        {!collapsed && (
          <Link to="/reports/goals" className="shrink-0 text-xs text-muted-foreground hover:text-foreground">
            All goals
          </Link>
        )}
      </div>
      {!collapsed && (
      <ul className="divide-y">
        {items.map(({ goal, category, progress }) => (
          <li key={goal.id}>
            <Link to={`/reports/goals/${goal.id}`} className="block space-y-1.5 py-2 first:pt-0 last:pb-0">
              <div className="flex items-center gap-2 text-sm">
                <span className={cn('size-2.5 shrink-0 rounded-full', categoryStyle(category?.color).dot)} />
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span className="truncate font-medium">{category?.description ?? 'Unknown category'}</span>
                  <span className={cn('shrink-0 text-xs', STATUS_TEXT[progress.status])}>{progress.message}</span>
                </span>
                {progress.status === 'met' && <Check className="size-4 text-green-500" />}
                {progress.target > 0 && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatDuration(progress.actual)} / {formatDuration(progress.target)}
                  </span>
                )}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </div>
              <GoalBar progress={progress} kind={goal.kind} className="h-2" />            </Link>
          </li>
        ))}
      </ul>
      )}
    </section>
  )
}
