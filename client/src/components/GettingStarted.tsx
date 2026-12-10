import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Circle, X } from 'lucide-react'
import { RemindersDialog } from '@/components/RemindersDialog'
import { api } from '@/lib/api'
import { useAllEvents } from '@/lib/eventStats'
import { useOnboarding } from '@/lib/onboarding'
import { checklistItems, type ChecklistId } from '@/lib/onboardingLogic'
import { useGoals } from '@/lib/useGoals'
import { cn } from '@/lib/utils'

const linkClass = 'underline underline-offset-2 hover:text-foreground'

/**
 * A short list of first things to try, for new accounts. Items tick themselves off as the person
 * does them, and the card goes away when they're all done or it's dismissed.
 */
export function GettingStarted({ onLogWithAi, canUseAi }: { onLogWithAi: () => void; canUseAi: boolean }) {
  const { ready, isNew, state, dismissChecklist } = useOnboarding()
  const events = useAllEvents()
  const goals = useGoals()
  const reminder = useQuery({ queryKey: ['reminder'], queryFn: api.getReminder })
  const [remindersOpen, setRemindersOpen] = useState(false)

  // Wait for the data, so ticks don't flash in after the card has already appeared.
  if (!ready || !isNew || state.checklistDismissed) return null
  if (!events.data || !goals.data) return null

  const items = checklistItems({
    eventCount: events.data.length,
    aiEventCount: events.data.filter((e) => e.source === 'ai').length,
    goalCount: goals.data.length,
    remindersOn: Boolean(reminder.data?.enabled || reminder.data?.morning_enabled),
  })
  if (items.every((i) => i.done)) return null

  const action: Record<ChecklistId, React.ReactNode> = {
    event: <span className="text-muted-foreground">Add one below.</span>,
    ai: canUseAi ? (
      <button type="button" className={cn(linkClass, 'text-muted-foreground')} onClick={onLogWithAi}>
        Open
      </button>
    ) : (
      <span className="text-muted-foreground">Add a category first.</span>
    ),
    goal: (
      <Link to="/reports/goals" className={cn(linkClass, 'text-muted-foreground')}>
        Open
      </Link>
    ),
    reminder: (
      <button type="button" className={cn(linkClass, 'text-muted-foreground')} onClick={() => setRemindersOpen(true)}>
        Open
      </button>
    ),
  }

  const left = items.filter((i) => !i.done).length

  return (
    <section className="rounded-lg border bg-muted/30 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">
          Getting started <span className="font-normal text-muted-foreground">· {left} to go</span>
        </h2>
        <button
          type="button"
          aria-label="Dismiss getting started"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={dismissChecklist}
        >
          <X className="size-4" />
        </button>
      </div>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2 text-sm">
            {item.done ? (
              <Check className="size-4 shrink-0 text-green-500" />
            ) : (
              <Circle className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className={cn(item.done && 'text-muted-foreground line-through')}>{item.label}</span>
            {!item.done && <span className="ml-auto text-xs">{action[item.id]}</span>}
          </li>
        ))}
      </ul>
      <RemindersDialog open={remindersOpen} onOpenChange={setRemindersOpen} />
    </section>
  )
}
