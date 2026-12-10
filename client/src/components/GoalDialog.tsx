import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, type Category, type Goal } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { WEEKDAY_SHORT, WEEK_ORDER } from '@/lib/goals'
import { dayKey } from '@/lib/mood'
import { cn } from '@/lib/utils'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The goal being edited. Leave out to add a new one. */
  goal?: Goal
  /** Categories that don't have a goal yet (one goal per category). */
  availableCategories: Category[]
  /** The edited goal's category, shown but not changeable. */
  editingCategory?: Category
}

export function GoalDialog({ open, onOpenChange, goal, availableCategories, editingCategory }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{goal ? 'Edit goal' : 'New goal'}</DialogTitle>
          <DialogDescription>
            {goal
              ? 'Past weeks are judged against the goal as it is now.'
              : 'Set how much time you want to spend, or stay under, in a category.'}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <GoalForm
            goal={goal}
            availableCategories={availableCategories}
            editingCategory={editingCategory}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn('flex-1 rounded-lg border px-3 py-1.5 text-sm transition hover:bg-muted', active && 'border-foreground bg-muted font-medium')}
    >
      {children}
    </button>
  )
}

function GoalForm({
  goal,
  availableCategories,
  editingCategory,
  onDone,
}: {
  goal?: Goal
  availableCategories: Category[]
  editingCategory?: Category
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [categoryId, setCategoryId] = useState<number | ''>(goal?.category_id ?? availableCategories[0]?.id ?? '')
  const [kind, setKind] = useState<Goal['kind']>(goal?.kind ?? 'at_least')
  const [period, setPeriod] = useState<Goal['period']>(goal?.period ?? 'week')
  const [hours, setHours] = useState(String(Math.floor((goal?.minutes ?? 300) / 60)))
  const [mins, setMins] = useState(String((goal?.minutes ?? 300) % 60))
  const [days, setDays] = useState<number[]>(goal?.days ?? [0, 1, 2, 3, 4, 5, 6])
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (minutes: number) => {
      const body = { kind, period, minutes, days }
      return goal
        ? api.updateGoal(goal.id, body)
        : api.createGoal({ ...body, category_id: Number(categoryId), start_date: dayKey(new Date()) })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goals'] })
      toast.success(goal ? 'Goal updated' : 'Goal added')
      onDone()
    },
    onError: (e: Error) => setError(e.message),
  })

  function toggleDay(day: number) {
    setDays((d) => (d.includes(day) ? d.filter((x) => x !== day) : [...d, day]))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    setError(null)
    const minutes = (Number(hours) || 0) * 60 + (Number(mins) || 0)
    if (!goal && categoryId === '') return setError('Pick a category.')
    if (!Number.isInteger(minutes) || minutes < 1) return setError('Enter an amount of time.')
    if (period === 'day' && minutes > 1440) return setError("A daily goal can't be more than 24 hours.")
    if (period === 'week' && minutes > 10080) return setError("A weekly goal can't be more than 168 hours.")
    if (days.length === 0) return setError('Pick at least one day.')
    save.mutate(minutes)
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor="goal-category" className="text-sm font-medium">
          Category
        </label>
        {goal ? (
          <p className="flex items-center gap-2 text-sm">
            <span className={cn('size-3 rounded-full', categoryStyle(editingCategory?.color).dot)} />
            {editingCategory?.description ?? 'Unknown category'}
          </p>
        ) : availableCategories.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every category already has a goal.</p>
        ) : (
          <select
            id="goal-category"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={categoryId}
            onChange={(e) => setCategoryId(Number(e.target.value))}
          >
            {availableCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.description}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid gap-1.5" role="radiogroup" aria-label="Type of goal">
        <span className="text-sm font-medium">Type</span>
        <div className="flex gap-2">
          <Choice active={kind === 'at_least'} onClick={() => setKind('at_least')}>
            At least
          </Choice>
          <Choice active={kind === 'at_most'} onClick={() => setKind('at_most')}>
            No more than
          </Choice>
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Amount of time</span>
        <div className="flex items-center gap-2">
          <Input type="number" inputMode="numeric" min={0} max={168} value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Hours" className="w-20" />
          <span className="text-sm text-muted-foreground">h</span>
          <Input type="number" inputMode="numeric" min={0} max={59} value={mins} onChange={(e) => setMins(e.target.value)} aria-label="Minutes" className="w-20" />
          <span className="text-sm text-muted-foreground">min</span>
        </div>
      </div>

      <div className="grid gap-1.5" role="radiogroup" aria-label="Per day or per week">
        <span className="text-sm font-medium">Per</span>
        <div className="flex gap-2">
          <Choice active={period === 'day'} onClick={() => setPeriod('day')}>
            Day
          </Choice>
          <Choice active={period === 'week'} onClick={() => setPeriod('week')}>
            Week
          </Choice>
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Days</span>
        <div className="flex flex-wrap gap-1.5">
          {WEEK_ORDER.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              onClick={() => toggleDay(d)}
              className={cn('rounded-md border px-2.5 py-1 text-sm transition hover:bg-muted', days.includes(d) && 'border-foreground bg-muted font-medium')}
            >
              {WEEKDAY_SHORT[d]}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {period === 'day'
            ? 'The goal applies on these days. Other days have no target.'
            : 'Only time on these days counts toward the weekly total.'}
        </p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending || (!goal && availableCategories.length === 0)}>
          {save.isPending ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </form>
  )
}
