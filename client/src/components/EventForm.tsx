import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { api, type Category, type TimeEvent } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { cn } from '@/lib/utils'
import { formatDuration, fromInputs, toDateInput, toTimeInput } from '@/lib/time'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
  /** When set, the form edits this event. Otherwise it creates a new one. */
  event?: TimeEvent | null
  /** Used for new events: the day shown and a suggested start time. */
  defaultStart: Date
}

export function EventForm(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        {/* Remount the inner form each time so its state resets. */}
        {props.open && (
          <FormBody key={props.event?.id ?? 'new'} {...props} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function FormBody({ onOpenChange, categories, event, defaultStart }: Props) {
  const queryClient = useQueryClient()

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

  const save = useMutation({
    mutationFn: () => {
      const input = {
        description: description.trim(),
        start_time: startDate.toISOString(),
        end_time: endDate.toISOString(),
        category_id: categoryId!,
      }
      return event ? api.updateEvent(event.id, input) : api.createEvent(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      toast.success(event ? 'Event updated' : 'Event added')
      onOpenChange(false)
    },
    onError: (e: Error) => setError(e.message),
  })

  const remove = useMutation({
    mutationFn: () => api.deleteEvent(event!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      toast.success('Event deleted')
      onOpenChange(false)
    },
    onError: (e: Error) => setError(e.message),
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!description.trim()) return setError('Please describe what you did.')
    if (categoryId === null || !categories.some((c) => c.id === categoryId)) {
      return setError('Please choose a category.')
    }
    if (!validTimes) return setError('Please enter a valid date and times.')
    if (duration <= 0) return setError('End time must be after start time.')
    save.mutate()
  }

  function addToStart(minutes: number) {
    if (!validTimes) return
    setEnd(toTimeInput(addMinutes(startDate, minutes)))
  }

  const busy = save.isPending || remove.isPending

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

      <DialogFooter>
        {event && (
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            className="sm:mr-auto"
            onClick={() => {
              if (window.confirm('Delete this event?')) remove.mutate()
            }}
          >
            Delete
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {save.isPending ? 'Saving...' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
    {/* Nested dialog: stays on top of this one and keeps the form's state. */}
    <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
    </>
  )
}
