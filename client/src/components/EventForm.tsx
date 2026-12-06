import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { addMinutes } from 'date-fns'
import { toast } from 'sonner'
import { CategoriesDialog } from '@/components/CategoriesDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { type Category } from '@/lib/api'
import { outbox } from '@/lib/outbox'
import { entryKeyFor, eventIdentity, type ViewEvent } from '@/lib/outboxLogic'
import { requestSync } from '@/lib/sync'
import { useOnline } from '@/lib/useOnline'
import { categoryStyle } from '@/lib/categories'
import { cn } from '@/lib/utils'
import { formatDuration, fromInputs, toDateInput, toTimeInput } from '@/lib/time'

const CHANGED_UNDER_YOU = 'This event changed while the form was open. Close it and open the event again.'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
  /** When set, the form edits this event. Otherwise it creates a new one. */
  event?: ViewEvent | null
  /** Used for new events: the day shown and a suggested start time. */
  defaultStart: Date
}

export function EventForm(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        {/* Remount the inner form each time so its state resets. */}
        {props.open && (
          <FormBody key={props.event ? eventIdentity(props.event) : 'new'} {...props} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function FormBody({ onOpenChange, categories, event, defaultStart }: Props) {
  const queryClient = useQueryClient()
  const online = useOnline()

  const initialStart = event ? new Date(event.start_time) : defaultStart
  const initialEnd = event ? new Date(event.end_time) : addMinutes(defaultStart, 30)

  const [description, setDescription] = useState(event?.description ?? '')
  const [categoryId, setCategoryId] = useState<number | null>(event?.category_id ?? null)
  const [date, setDate] = useState(toDateInput(initialStart))
  const [start, setStart] = useState(toTimeInput(initialStart))
  const [end, setEnd] = useState(toTimeInput(initialEnd))
  const [error, setError] = useState<string | null>(null)
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  const startDate = fromInputs(date, start)
  const endDate = fromInputs(date, end)
  const validTimes = !isNaN(startDate.getTime()) && !isNaN(endDate.getTime())
  const duration = validTimes
    ? Math.round((endDate.getTime() - startDate.getTime()) / 60000)
    : 0

  const ref = event ? { id: event.id, client_id: event.client_id } : null

  // Changes are written to the outbox on this device and sent to the server in the background,
  // so saving works the same with or without a connection.
  function afterChange(message: string) {
    void requestSync(queryClient)
    toast.success(online ? message : `${message} on this device. It will sync when you're back online.`)
    onOpenChange(false)
  }

  function save() {
    const input = {
      description: description.trim(),
      start_time: startDate.toISOString(),
      end_time: endDate.toISOString(),
      category_id: categoryId!,
    }
    if (event && ref) {
      if (!outbox.edit(ref, input, event.source)) return setError(CHANGED_UNDER_YOU)
    } else {
      outbox.create(input)
    }
    afterChange(event ? 'Event updated' : 'Event added')
  }

  function remove() {
    if (!ref) return
    if (!outbox.remove(ref)) return setError(CHANGED_UNDER_YOU)
    afterChange('Event deleted')
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!description.trim()) return setError('Please describe what you did.')
    if (categoryId === null || !categories.some((c) => c.id === categoryId)) {
      return setError('Please choose a category.')
    }
    if (!validTimes) return setError('Please enter a valid date and times.')
    if (duration <= 0) return setError('End time must be after start time.')
    save()
  }

  function addToStart(minutes: number) {
    if (!validTimes) return
    setEnd(toTimeInput(addMinutes(startDate, minutes)))
  }

  return (
    <>
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{event ? 'Edit event' : 'Add event'}</DialogTitle>
      </DialogHeader>

      <div className="grid gap-1.5">
        <Label htmlFor="description">What did you do?</Label>
        <Input
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Study algorithms"
          autoFocus
        />
      </div>

      <div className="grid gap-1.5">
        <div className="flex items-center justify-between">
          <Label>Category</Label>
          <Button type="button" variant="link" size="xs" onClick={() => setCategoriesOpen(true)}>
            Manage categories
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => {
            const style = categoryStyle(c.color)
            const selected = categoryId === c.id
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryId(c.id)}
                aria-pressed={selected}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition',
                  selected ? cn(style.chip, 'border-transparent font-medium') : 'hover:bg-muted',
                )}
              >
                <span className={cn('size-2 rounded-full', style.dot)} />
                {c.description}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="date">Date</Label>
          <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="start">Start</Label>
          <Input id="start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="end">End</Label>
          <Input id="end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[15, 30, 60].map((m) => (
            <Button key={m} type="button" variant="outline" size="sm" onClick={() => addToStart(m)}>
              {m === 60 ? '1h' : `${m}m`}
            </Button>
          ))}
        </div>
        <span className="text-sm text-muted-foreground">
          Duration: {duration > 0 ? formatDuration(duration) : '-'}
        </span>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {event?.syncState === 'failed' && ref && (
        <div role="alert" className="grid gap-2 rounded-lg border border-destructive/30 p-3 text-sm">
          <p className="text-destructive">
            The server didn't accept this change{event.syncError ? `: ${event.syncError}` : '.'} Fix it and
            save again, or discard it.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              outbox.discard(entryKeyFor(ref))
              onOpenChange(false)
            }}
          >
            Discard this change
          </Button>
        </div>
      )}

      {!online && (
        <p className="text-xs text-muted-foreground">
          You're offline. Changes are saved on this device and sync when you're back online.
        </p>
      )}

      <DialogFooter>
        {event && (
          <Button
            type="button"
            variant="destructive"
            className="sm:mr-auto"
            onClick={() => {
              if (window.confirm('Delete this event?')) remove()
            }}
          >
            Delete
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
    {/* Nested dialog: stays on top of this one and keeps the form's state. */}
    <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
    </>
  )
}
