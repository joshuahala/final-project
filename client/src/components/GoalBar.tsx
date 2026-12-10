import { STATUS_FILL } from '@/lib/goalColors'
import type { Progress } from '@/lib/goals'
import { cn } from '@/lib/utils'

/**
 * Progress toward a goal. An "at least" bar fills up to the target. An "at most" bar has a limit
 * line at the target and turns red past it. The small tick is where you "should be" by now.
 */
export function GoalBar({ progress, kind, className }: { progress: Progress; kind: 'at_least' | 'at_most'; className?: string }) {
  const { target, actual, pace, status } = progress
  // "At most" leaves room past the limit so going over is visible.
  const scale = kind === 'at_most' ? Math.max(target * 1.25, actual) : target
  const pct = (minutes: number) => (scale > 0 ? Math.min(100, (minutes / scale) * 100) : 0)

  return (
    <div className={cn('relative h-2.5 rounded-full bg-muted', className)} role="img" aria-label={`${actual} of ${target} minutes`}>
      <div className={cn('h-full rounded-full transition-[width]', STATUS_FILL[status])} style={{ width: `${pct(actual)}%` }} />
      {kind === 'at_most' && target > 0 && (
        <div className="absolute inset-y-[-3px] w-0.5 rounded bg-foreground" style={{ left: `${pct(target)}%` }} title="Limit" />
      )}
      {pace !== null && pace > 0 && (
        <div
          className="absolute inset-y-[-2px] w-0.5 rounded bg-foreground/50"
          style={{ left: `${pct(pace)}%` }}
          title={kind === 'at_least' ? 'Where you should be by now' : 'Allowance used so far if spread evenly'}
        />
      )}
    </div>
  )
}
