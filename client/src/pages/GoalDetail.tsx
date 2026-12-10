import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Check, ChevronLeft, Pencil, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { GoalBar } from '@/components/GoalBar'
import { GoalDialog } from '@/components/GoalDialog'
import { OfflineNotice } from '@/components/OfflineNotice'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { STATUS_TEXT } from '@/lib/goalColors'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import {
  currentProgress,
  dailyShare,
  daysOfWeek,
  describeAmount,
  describeDays,
  minutesByDay,
  pastWeeks,
  weeksInARow,
  weekStartOf,
} from '@/lib/goals'
import { formatDuration } from '@/lib/time'
import { useGoals, useNow } from '@/lib/useGoals'
import { useOnline } from '@/lib/useOnline'
import { cn } from '@/lib/utils'

const HISTORY_WEEKS = 12
const SHOWN_WEEKS = 8

export default function GoalDetail() {
  const { id } = useParams()
  const goals = useGoals()
  const { data: categories = [] } = useCategories()
  const events = useAllEvents()
  const online = useOnline()
  const now = useNow()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)

  const goal = goals.data?.find((g) => g.id === Number(id))
  const category = categories.find((c) => c.id === goal?.category_id)

  const remove = useMutation({
    mutationFn: (goalId: number) => api.deleteGoal(goalId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goals'] })
      toast.success('Goal deleted')
      navigate('/reports/goals')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const back = (
    <Link to="/reports/goals" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" /> Goals
    </Link>
  )

  if (goals.isPending) {
    return (
      <div className="space-y-4">
        {back}
        {goals.fetchStatus === 'paused' ? <OfflineNotice what="This goal isn't" /> : <p className="text-sm text-muted-foreground">Loading…</p>}
      </div>
    )
  }
  if (!goal) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-sm text-muted-foreground">That goal doesn't exist. It may have been deleted.</p>
      </div>
    )
  }

  const style = categoryStyle(category?.color)
  const byDay = minutesByDay(events.data ?? [], goal.category_id)
  const progress = currentProgress(goal, byDay, now)
  const week = daysOfWeek(goal, byDay, weekStartOf(now), now)
  const history = pastWeeks(goal, byDay, now, HISTORY_WEEKS)
  const streak = weeksInARow(history)
  const share = dailyShare(goal)
  const chartMax = Math.max(share * 1.25, ...week.map((d) => d.minutes), 1)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        {back}
        <div className="flex items-center gap-2">
          <span className={cn('size-3.5 shrink-0 rounded-full', style.dot)} />
          <h1 className="flex-1 truncate text-xl font-semibold">{category?.description ?? 'Unknown category'}</h1>
          <Button variant="outline" size="sm" disabled={!online} onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          <Button
            variant="destructive"
            size="icon-sm"
            aria-label="Delete goal"
            disabled={!online || remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete the goal for "${category?.description ?? 'this category'}"?`)) remove.mutate(goal.id)
            }}
          >
            <Trash2 />
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {describeAmount(goal)} · {describeDays(goal.days)}
        </p>
        <p className="text-xs text-muted-foreground">
          Counting since {format(new Date(`${goal.start_date}T00:00`), 'MMM d, yyyy')}
        </p>
      </div>

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-sm font-medium text-muted-foreground">{goal.period === 'day' ? 'Today' : 'This week'}</h2>
        <GoalBar progress={progress} kind={goal.kind} className="h-3" />
        <div className="flex items-baseline justify-between gap-2">
          <span className={cn('text-sm', STATUS_TEXT[progress.status])}>{progress.message}</span>
          {progress.target > 0 && (
            <span className="shrink-0 text-sm tabular-nums">
              {formatDuration(progress.actual)} of {formatDuration(progress.target)}
            </span>
          )}
        </div>
        {progress.pace !== null && progress.pace > 0 && (
          <p className="text-xs text-muted-foreground">
            The tick marks {goal.kind === 'at_least' ? 'where you should be by now' : 'your allowance so far if spread evenly'} ({formatDuration(progress.pace)}).
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground">Each day this week</h2>
        <div className="relative">
          <div className="flex h-32 items-end gap-2">
            {week.map((d) => (
              <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-muted-foreground tabular-nums">{d.minutes > 0 ? formatDuration(d.minutes) : ''}</span>
                <div
                  className={cn('w-full max-w-8 rounded-t-sm', style.dot, !d.applies && 'opacity-30', d.when === 'future' && 'opacity-30')}
                  style={{ height: `${(d.minutes / chartMax) * 85}%`, minHeight: d.minutes > 0 ? 2 : 0 }}
                  title={`${format(d.date, 'EEE MMM d')}: ${formatDuration(d.minutes)}${d.applies ? '' : ' (not counted)'}`}
                />
              </div>
            ))}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-foreground/60"
            style={{ bottom: `calc(${(share / chartMax) * 85}% + 1.1rem)` }}
          />
          <div className="mt-1 flex gap-2">
            {week.map((d) => (
              <span
                key={d.key}
                className={cn('flex-1 text-center text-xs', d.when === 'today' ? 'font-semibold text-foreground' : 'text-muted-foreground')}
              >
                {format(d.date, 'EEE')}
              </span>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          The dashed line is {goal.period === 'day' ? 'your goal' : 'an even daily share of your weekly goal'} ({formatDuration(share)}).
          Faded days aren't counted.
        </p>
      </section>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-muted-foreground">Past weeks</h2>
          {streak > 0 && (
            <span className="text-sm text-green-600 dark:text-green-400">
              {streak} week{streak === 1 ? '' : 's'} in a row
            </span>
          )}
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No finished weeks yet. Check back next week.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {history.slice(0, SHOWN_WEEKS).map((w) => (
              <li key={w.weekStart.toISOString()} className="flex items-center gap-3 px-3 py-2 text-sm">
                {w.met ? <Check className="size-4 shrink-0 text-green-500" /> : <X className="size-4 shrink-0 text-red-500" />}
                <span className="flex-1">{format(w.weekStart, 'MMM d')} week</span>
                <span className="tabular-nums text-muted-foreground">
                  {goal.period === 'day'
                    ? `${w.daysMet} of ${w.daysTotal} day${w.daysTotal === 1 ? '' : 's'}`
                    : `${formatDuration(w.actual)} of ${formatDuration(w.target)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <GoalDialog open={editing} onOpenChange={setEditing} goal={goal} availableCategories={[]} editingCategory={category} />
    </div>
  )
}
