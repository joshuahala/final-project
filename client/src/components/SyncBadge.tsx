import { type ViewEvent } from '@/lib/outboxLogic'
import { cn } from '@/lib/utils'

/** Marks an event that hasn't reached the server yet, or that the server refused. */
export function SyncBadge({ event }: { event: ViewEvent }) {
  if (event.syncState === 'synced') return null
  const failed = event.syncState === 'failed'
  return (
    <span
      title={failed ? event.syncError : 'Saved on this device, waiting to sync'}
      className={cn(
        'shrink-0 rounded px-1 text-[10px] font-normal',
        failed ? 'bg-destructive/10 text-destructive' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
      )}
    >
      {failed ? 'Not saved' : 'Not synced'}
    </span>
  )
}
