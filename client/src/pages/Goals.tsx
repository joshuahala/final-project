import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { GoalBar } from '@/components/GoalBar'
import { GoalDialog } from '@/components/GoalDialog'
import { OfflineNotice } from '@/components/OfflineNotice'
import { Button } from '@/components/ui/button'
import { categoryStyle } from '@/lib/categories'
import { STATUS_TEXT } from '@/lib/goalColors'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import { currentProgress, describeAmount, describeDays, minutesByDay } from '@/lib/goals'
import { useGoals, useNow } from '@/lib/useGoals'
import { useOnline } from '@/lib/useOnline'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

export default function Goals() {
  const goals = useGoals()
  const { data: categories = [] } = useCategories()
  const events = useAllEvents()
  const online = useOnline()
  const now = useNow()
  const [adding, setAdding] = useState(false)

  const withGoal = new Set((goals.data ?? []).map((g) => g.category_id))
  const available = categories.filter((c) => !withGoal.has(c.id))
  const offlineEmpty = goals.isPending && goals.fetchStatus === 'paused'

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">Goals</h1>
          <Button size="sm" disabled={!online || available.length === 0} onClick={() => setAdding(true)}>
            <Plus /> New goal
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">One goal per category. The tick on each bar is where you should be by now.</p>
      </div>

      {offlineEmpty && <OfflineNotice what="Your goals aren't" />}
      {goals.isError && !goals.data && <p className="text-sm text-destructive">Couldn't load goals. {goals.error.message}</p>}
      {goals.isPending && !offlineEmpty && <p className="text-sm text-muted-foreground">Loading…</p>}
      {goals.data?.length === 0 && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No goals yet. Add one, like "at least 5 hours of Fitness a week" or "no more than 2 hours of Recreation a day".
        </p>
      )}

      <ul className="space-y-3">
        {goals.data?.map((goal) => {
          const category = categories.find((c) => c.id === goal.category_id)
          const progress = currentProgress(goal, minutesByDay(events.data ?? [], goal.category_id), now)
          return (
            <li key={goal.id}>
              <Link to={`/reports/goals/${goal.id}`} className="block space-y-2 rounded-lg border p-4 transition hover:bg-muted">
                <div className="flex items-center gap-2">
                  <span className={cn('size-3 shrink-0 rounded-full', categoryStyle(category?.color).dot)} />
                  <span className="flex-1 truncate font-medium">{category?.description ?? 'Unknown category'}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </div>
                <p className="text-sm text-muted-foreground">
                  {describeAmount(goal)} · {describeDays(goal.days)}
                </p>
                <GoalBar progress={progress} kind={goal.kind} />
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className={STATUS_TEXT[progress.status]}>{progress.message}</span>
                  {progress.target > 0 && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDuration(progress.actual)} of {formatDuration(progress.target)}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          )
        })}
      </ul>

      <GoalDialog open={adding} onOpenChange={setAdding} availableCategories={available} />
    </div>
  )
}
