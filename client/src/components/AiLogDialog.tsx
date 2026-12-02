import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, type Category, type EventProposal } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { formatDuration, fromInputs } from '@/lib/time'
import { cn } from '@/lib/utils'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
}

export function AiLogDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {/* Remount each time it opens so it starts fresh. */}
        {props.open && <Body {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function minutesBetween(p: EventProposal): number {
  const start = fromInputs(p.date, p.start)
  const end = fromInputs(p.date, p.end)
  return Math.round((end.getTime() - start.getTime()) / 60000)
}

function Body({ onOpenChange, categories }: Props) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [proposals, setProposals] = useState<EventProposal[] | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const parse = useMutation({
    mutationFn: () => {
      const now = new Date()
      return api.parseDayText({
        text,
        today: format(now, 'yyyy-MM-dd'),
        time: format(now, 'HH:mm'),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
    },
    onSuccess: (result) => {
      setProposals(result.events)
      setNotes(result.notes)
      setError(null)
    },
    onError: (e: Error) => setError(e.message),
  })

  const save = useMutation({
    mutationFn: () =>
      api.createAiEvents(
        (proposals ?? []).map((p) => ({
          description: p.description.trim(),
          start_time: fromInputs(p.date, p.start).toISOString(),
          end_time: fromInputs(p.date, p.end).toISOString(),
          category_id: p.category_id,
        })),
      ),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      toast.success(`Added ${created.length} event${created.length === 1 ? '' : 's'}`)
      onOpenChange(false)
    },
    onError: (e: Error) => setError(e.message),
  })

  function update(index: number, patch: Partial<EventProposal>) {
    setProposals((list) => (list ?? []).map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }

  const invalid = (proposals ?? []).some(
    (p) => !p.description.trim() || isNaN(minutesBetween(p)) || minutesBetween(p) <= 0,
  )

  // Step 2: review and adjust
  if (proposals) {
    return (
      <div className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Review events</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Nothing is saved yet. Adjust anything that looks wrong, then add them.
        </p>
        {notes && <p className="rounded-lg bg-muted p-3 text-sm">{notes}</p>}

        {proposals.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No events found in that text.
          </p>
        ) : (
          <ul className="max-h-[50vh] space-y-3 overflow-y-auto">
            {proposals.map((p, i) => {
              const minutes = minutesBetween(p)
              return (
                <li key={i} className="grid gap-2 rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <Input
                      value={p.description}
                      onChange={(e) => update(i, { description: e.target.value })}
                      aria-label="Description"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove event"
                      onClick={() => setProposals(proposals.filter((_, j) => j !== i))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input type="date" className="w-auto" value={p.date} onChange={(e) => update(i, { date: e.target.value })} />
                    <Input type="time" className="w-auto" value={p.start} onChange={(e) => update(i, { start: e.target.value })} />
                    <span className="text-muted-foreground">to</span>
                    <Input type="time" className="w-auto" value={p.end} onChange={(e) => update(i, { end: e.target.value })} />
                    <span className={cn('ml-auto text-sm', minutes > 0 ? 'text-muted-foreground' : 'text-destructive')}>
                      {minutes > 0 ? formatDuration(minutes) : 'Check times'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((c) => {
                      const style = categoryStyle(c.color)
                      const selected = p.category_id === c.id
                      return (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => update(i, { category_id: c.id })}
                          className={cn(
                            'flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition',
                            selected ? cn(style.chip, 'border-transparent font-medium') : 'hover:bg-muted',
                          )}
                        >
                          <span className={cn('size-2 rounded-full', style.dot)} />
                          {c.description}
                        </button>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setProposals(null)}>
            Back
          </Button>
          <Button
            type="button"
            disabled={save.isPending || proposals.length === 0 || invalid}
            onClick={() => {
              setError(null)
              save.mutate()
            }}
          >
            {save.isPending ? 'Saving...' : `Add ${proposals.length} event${proposals.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </div>
    )
  }

  // Step 1: describe
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        parse.mutate()
      }}
    >
      <DialogHeader>
        <DialogTitle>Log with AI</DialogTitle>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">
        Describe your day, a single task, or a couple of days. You'll review everything before it's saved.
      </p>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="e.g. Woke up and read scriptures for 20 minutes, then worked 9 to 1, lunch, then 2 hours on my algorithms homework and a run at 6."
        rows={6}
        autoFocus
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={parse.isPending || !text.trim()}>
          <Sparkles /> {parse.isPending ? 'Thinking...' : 'Review events'}
        </Button>
      </DialogFooter>
    </form>
  )
}
