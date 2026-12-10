import type { Status } from './goals.ts'

/** Bar fill color for each progress status. */
export const STATUS_FILL: Record<Status, string> = {
  met: 'bg-green-500',
  ok: 'bg-green-500',
  on_pace: 'bg-green-500',
  in_progress: 'bg-blue-500',
  behind: 'bg-amber-500',
  warn: 'bg-amber-500',
  over: 'bg-red-500',
  rest: 'bg-muted-foreground/40',
  upcoming: 'bg-muted-foreground/40',
}

/** Text color for each progress status. */
export const STATUS_TEXT: Record<Status, string> = {
  met: 'text-green-600 dark:text-green-400',
  ok: 'text-green-600 dark:text-green-400',
  on_pace: 'text-green-600 dark:text-green-400',
  in_progress: 'text-blue-600 dark:text-blue-400',
  behind: 'text-amber-600 dark:text-amber-400',
  warn: 'text-amber-600 dark:text-amber-400',
  over: 'text-red-600 dark:text-red-400',
  rest: 'text-muted-foreground',
  upcoming: 'text-muted-foreground',
}
