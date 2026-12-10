import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Smile } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, type DayMood } from '@/lib/api'
import { dayKey, moodFor, MOODS } from '@/lib/mood'
import { useOnline } from '@/lib/useOnline'
import { cn } from '@/lib/utils'

/**
 * Shows how the day felt (an emoji, or a plain face when not set) and opens a picker.
 * `openFromLink`: when the page was opened with ?mood=1 (the evening reminder does that), the
 * picker opens by itself, once.
 */
export function MoodButton({ day, openFromLink = false }: { day: Date; openFromLink?: boolean }) {
  const key = dayKey(day)
  const online = useOnline()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [params, setParams] = useSearchParams()

  const { data } = useQuery({
    queryKey: ['mood', key],
    queryFn: async () => (await api.getMoods(key, key))[0] ?? null,
  })
  const current = moodFor(data?.mood)

  useEffect(() => {
    if (openFromLink && params.get('mood')) {
      setOpen(true)
      const next = new URLSearchParams(params)
      next.delete('mood')
      setParams(next, { replace: true })
    }
  }, [openFromLink, params, setParams])

  const save = useMutation({
    // value null clears the mood
    mutationFn: async (value: number | null) => {
      if (value === null) await api.clearMood(key)
      else await api.setMood(key, value)
    },
    onMutate: async (value): Promise<{ before: DayMood | null | undefined }> => {
      await queryClient.cancelQueries({ queryKey: ['mood', key] })
      const before = queryClient.getQueryData<DayMood | null>(['mood', key])
      queryClient.setQueryData(['mood', key], value === null ? null : { day: key, mood: value })
      setOpen(false)
      return { before }
    },
    onError: (e, _value, context) => {
      queryClient.setQueryData(['mood', key], context?.before ?? null)
      toast.error(`Couldn't save your mood. ${e.message}`)
    },
    // Refreshes this day and any month view of the Mood Calendar.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['mood'] }),
  })

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        aria-label={current ? `Mood: ${current.label}. Change` : 'Set mood'}
        title={current ? `Mood: ${current.label}` : 'How was your day?'}
        className="shrink-0"
      >
        {current ? <span className="text-base leading-none">{current.emoji}</span> : <Smile />}
        <span className="hidden sm:inline">Mood</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>How was your day?</DialogTitle>
            <DialogDescription>Pick the face that fits.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-5 gap-2">
            {MOODS.map((m) => (
              <button
                key={m.value}
                type="button"
                disabled={!online}
                onClick={() => save.mutate(m.value)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border p-2 text-xs text-muted-foreground transition hover:bg-muted disabled:opacity-50',
                  current?.value === m.value && 'border-foreground bg-muted text-foreground',
                )}
              >
                <span className="text-3xl leading-none">{m.emoji}</span>
                {m.label}
              </button>
            ))}
          </div>
          {!online && <p className="text-sm text-muted-foreground">Setting a mood needs an internet connection.</p>}
          {current && (
            <Button variant="ghost" size="sm" disabled={!online} onClick={() => save.mutate(null)}>
              Clear mood
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
