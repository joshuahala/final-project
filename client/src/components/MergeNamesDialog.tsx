import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { useCategories } from '@/lib/eventStats'
import { categoriesOf, type MergeCandidates, type NameCount } from '@/lib/similarNames'
import { useOnline } from '@/lib/useOnline'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  candidates: MergeCandidates
  /** Called with the name everything was renamed to (only when something was merged). */
  onMerged: (name: string) => void
}

type Step = 'select' | 'keep' | 'category' | 'ignore'

const TITLES: Record<Step, { title: string; description: string }> = {
  select: {
    title: 'Which events are the same?',
    description: 'Tick the names that are really the same event. Leave the others unticked.',
  },
  keep: { title: 'Which name do you want to keep?', description: 'Every ticked event will be renamed to it.' },
  category: {
    title: 'Which category should they use?',
    description: 'These events are in different categories. A merged event can only have one, so pick the one to use.',
  },
  ignore: {
    title: 'Ignore the unticked ones?',
    description: 'Should these be left alone from now on, or suggested again later?',
  },
}

export function MergeNamesDialog({ open, onOpenChange, candidates, onMerged }: Props) {
  const [step, setStep] = useState<Step>('select')
  const { title, description } = TITLES[step]
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setStep('select')
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {open && (
          <MergeWizard
            candidates={candidates}
            step={step}
            setStep={setStep}
            onMerged={onMerged}
            onDone={() => {
              setStep('select')
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MergeWizard({
  candidates,
  step,
  setStep,
  onMerged,
  onDone,
}: {
  candidates: MergeCandidates
  step: Step
  setStep: (step: Step) => void
  onMerged: (name: string) => void
  onDone: () => void
}) {
  const online = useOnline()
  const queryClient = useQueryClient()
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [chosen, setChosen] = useState('')
  const [custom, setCustom] = useState('')
  const [categoryChoice, setCategoryChoice] = useState<number | null>(null) // null: not picked yet; the merge can't continue until it is
  const { data: categories = [] } = useCategories()
  const categoryName = (id: number) => categories.find((c) => c.id === id)?.description ?? 'Unknown category'
  const categoryLabel = (n: NameCount) => n.categoryIds.map(categoryName).join(', ')

  // This event's own main spelling is always part of the merge; everything else is optional.
  const everything = [...candidates.own, ...candidates.similar]
  const anchor = everything[0]?.name ?? ''
  const selected = everything.filter((n) => n.name === anchor || !excluded.has(n.name))
  const mergeNeeded = selected.length > 1
  // Only other events (not case variants of this one) are worth remembering as "different".
  const unselected = candidates.similar.filter((n) => excluded.has(n.name))

  const mixedCategories = mergeNeeded ? categoriesOf(selected) : []
  const needsCategoryStep = mixedCategories.length > 1
  const category = needsCategoryStep && categoryChoice !== null && mixedCategories.includes(categoryChoice) ? categoryChoice : null

  const keep = !mergeNeeded
    ? anchor
    : custom.trim() || (selected.some((o) => o.name === chosen) ? chosen : anchor)
  const toChange = selected.filter((o) => o.name !== keep)
  const eventCount = toChange.reduce((sum, o) => sum + o.count, 0)

  const finish = useMutation({
    mutationFn: async (ignore: boolean) => {
      if (toChange.length > 0) await api.renameEvents({
          from: toChange.map((o) => o.name),
          to: keep,
          ...(category !== null ? { category_id: category } : {}),
        })
      if (ignore && unselected.length > 0) {
        await api.ignoreNamePairs(unselected.map((u) => ({ a: keep, b: u.name })))
      }
    },
    // Even when the second request fails, the first may have gone through, so always refresh.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['events'] }),
        queryClient.invalidateQueries({ queryKey: ['ignored-names'] }),
      ]),
    onSuccess: (_data, ignore) => {
      const merged = toChange.length > 0
      if (merged) toast.success(`Renamed ${eventCount} ${eventCount === 1 ? 'event' : 'events'} to "${keep}"`)
      else if (ignore) toast.success("Got it, those won't be suggested again")
      if (merged) onMerged(keep)
      onDone()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const toggle = (name: string) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  const busy = finish.isPending
  /** What comes after the current step: the next question, or saving. */
  const afterSelect = () => (mergeNeeded ? setStep('keep') : setStep('ignore'))
  const afterCategory = () => (unselected.length > 0 ? setStep('ignore') : finish.mutate(false))
  const afterKeep = () => (needsCategoryStep ? setStep('category') : afterCategory())
  const lastQuestionLabel = unselected.length > 0 ? 'Next' : busy ? 'Merging...' : 'Merge'

  return (
    <div className="grid gap-4">
      {step === 'select' && (
        <>
          <fieldset className="grid gap-1.5">
            {everything.map((n) => (
              <label key={n.name} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={n.name === anchor || !excluded.has(n.name)}
                  disabled={n.name === anchor}
                  onChange={() => toggle(n.name)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{n.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{categoryLabel(n)}</span>
                </span>
                <span className="text-xs text-muted-foreground">{n.count}×</span>
              </label>
            ))}
          </fieldset>
          <Button disabled={!mergeNeeded && unselected.length === 0} onClick={afterSelect}>
            Next
          </Button>
        </>
      )}

      {step === 'keep' && (
        <>
          <fieldset className="grid gap-1.5">
            {selected.map((o) => (
              <label key={o.name} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="keep-name"
                  checked={!custom.trim() && keep === o.name}
                  onChange={() => {
                    setChosen(o.name)
                    setCustom('')
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{categoryLabel(o)}</span>
                </span>
                <span className="text-xs text-muted-foreground">{o.count}×</span>
              </label>
            ))}
            <Input
              placeholder="Or type a different name"
              value={custom}
              maxLength={500}
              onChange={(e) => setCustom(e.target.value)}
            />
          </fieldset>
          <p className="text-sm text-muted-foreground">
            {eventCount > 0
              ? `${eventCount} ${eventCount === 1 ? 'event' : 'events'} will be renamed to "${keep}". Categories stay as they are.`
              : 'Nothing to rename with this name.'}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep('select')}>
              Back
            </Button>
            <Button
              className="flex-1"
              disabled={!keep || busy || (!needsCategoryStep && unselected.length === 0 && (!online || eventCount === 0))}
              onClick={afterKeep}
            >
              {needsCategoryStep ? 'Next' : lastQuestionLabel}
            </Button>
          </div>
        </>
      )}

      {step === 'category' && (
        <>
          <fieldset className="grid gap-1.5">
            {mixedCategories.map((id) => (
              <label key={id} className="flex items-center gap-2 text-sm">
                <input type="radio" name="merge-category" checked={category === id} onChange={() => setCategoryChoice(id)} />
                {categoryName(id)}
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep('keep')}>
              Back
            </Button>
            <Button
              className="flex-1"
              disabled={busy || category === null || (unselected.length === 0 && !online)}
              onClick={afterCategory}
            >
              {lastQuestionLabel}
            </Button>
          </div>
        </>
      )}

      {step === 'ignore' && (
        <>
          <ul className="grid gap-1 text-sm">
            {unselected.map((u) => (
              <li key={u.name} className="flex gap-2">
                <span className="flex-1 truncate">{u.name}</span>
                <span className="text-xs text-muted-foreground">{u.count}×</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {mergeNeeded
              ? `${eventCount} ${eventCount === 1 ? 'event' : 'events'} will be renamed to "${keep}". `
              : 'Nothing will be renamed. '}
            {category !== null && `They will all be in ${categoryName(category)}. `}
            Ignoring means these names are never suggested as the same as "{keep}" again.
          </p>
          <div className="grid gap-2">
            <Button disabled={!online || busy} onClick={() => finish.mutate(true)}>
              {busy ? 'Saving...' : mergeNeeded ? 'Merge and ignore them in future' : 'Ignore them in future'}
            </Button>
            {mergeNeeded && (
              <Button variant="outline" disabled={!online || busy} onClick={() => finish.mutate(false)}>
                Merge, but ask me again later
              </Button>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setStep(needsCategoryStep ? 'category' : mergeNeeded ? 'keep' : 'select')}>
                Back
              </Button>
              {!mergeNeeded && (
                <Button variant="ghost" disabled={busy} onClick={onDone}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </>
      )}
      {!online && <p className="text-xs text-muted-foreground">You need to be online to save changes.</p>}
    </div>
  )
}
