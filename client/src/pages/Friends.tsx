import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { CategoryRows } from '@/components/CategoryBreakdown'
import { FriendWeekChart } from '@/components/WeekChart'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type ShareEntry } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { buildFriendDigest, goalMessage } from '@/lib/friends'
import { weekStartOf } from '@/lib/goals'
import { dayKey } from '@/lib/mood'
import { formatDuration } from '@/lib/time'
import { useNow } from '@/lib/useGoals'
import { useOnline } from '@/lib/useOnline'
import { formatDelta } from '@/lib/weeklyReport'

const SHARES_KEY = ['shares']

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  )
}

/** A circle that fills as a goal gets closer. It turns into a check once the goal is met. */
function ProgressRing({ progress, met, color }: { progress: number; met: boolean; color: string }) {
  const r = 18
  const circumference = 2 * Math.PI * r
  return (
    <span className="relative flex size-11 items-center justify-center" role="img" aria-label={met ? 'Goal met' : `${Math.round(progress * 100)}% of the way`}>
      <svg viewBox="0 0 44 44" className="size-11 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" strokeWidth="5" className="stroke-muted" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - Math.max(0, Math.min(1, progress)))}
          className="transition-[stroke-dashoffset]"
        />
      </svg>
      {met && <Check className="absolute size-4 text-foreground" />}
    </span>
  )
}

function FriendCard({ share, weekStart, onLeave }: { share: ShareEntry; weekStart: Date; onLeave: () => void }) {
  const now = useNow()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const query = {
    from: addDays(weekStart, -7).toISOString(),
    to: addDays(weekStart, 7).toISOString(),
    week: dayKey(weekStart),
    today: dayKey(now),
    tz,
  }
  const { data, error, isLoading } = useQuery({
    queryKey: ['share-week', share.id, query.week, query.today],
    queryFn: () => api.getShareWeek(share.id, query),
  })

  const digest = data ? buildFriendDigest({ rows: data.minutes, weekStart, now }) : null
  const categoryById = new Map((data?.categories ?? []).map((c) => [c.id, c]))
  const name = (id: number) => categoryById.get(id)?.description ?? 'Unknown'

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">{share.email}</div>
          {digest && digest.totalMinutes > 0 && (
            <div className="text-sm text-muted-foreground">
              <span className="text-lg font-semibold text-foreground">{formatDuration(digest.totalMinutes)}</span> logged on{' '}
              {digest.loggedDays} of 7 days
              {(digest.prevTotalMinutes > 0 || digest.totalMinutes > 0) && (
                <span className="text-xs"> · {formatDelta(digest.totalMinutes - digest.prevTotalMinutes)} vs last week</span>
              )}
            </div>
          )}
        </div>
        <Button size="xs" variant="ghost" onClick={onLeave}>
          Stop seeing
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}

      {digest && digest.totalMinutes === 0 && (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Nothing logged this week.</p>
      )}

      {digest && digest.totalMinutes > 0 && (
        <CategoryRows
          minutes={new Map(digest.categories.map((c) => [c.id, c.minutes]))}
          categoryById={categoryById}
          extra={(id) => {
            const c = digest.categories.find((x) => x.id === id)
            return c ? <span className="text-xs"> · {formatDelta(c.minutes - c.prevMinutes)}</span> : null
          }}
        />
      )}

      {data && digest && digest.totalMinutes > 0 && (
        <FriendWeekChart rows={data.minutes} categories={data.categories} weekStart={weekStart} />
      )}

      {data && data.goals.length > 0 && digest && (
        <div className="space-y-3 border-t pt-3">
          <p className="text-sm">{goalMessage(data.goals, digest.complete)}</p>
          <ul className="flex flex-wrap gap-4">
            {data.goals.map((g) => (
              <li key={`${g.category_id}-${g.scope}`} className="flex w-16 flex-col items-center gap-1 text-center">
                <ProgressRing progress={g.progress} met={g.met} color={categoryStyle(categoryById.get(g.category_id)?.color).hex} />
                <span className="w-full truncate text-xs text-muted-foreground">{name(g.category_id)}</span>
              </li>
            ))}
          </ul>
          {!digest.complete && <p className="text-xs text-muted-foreground">The week isn't over, so this can still change.</p>}
        </div>
      )}
    </section>
  )
}

export default function Friends() {
  const now = useNow()
  const online = useOnline()
  const queryClient = useQueryClient()
  const thisWeek = weekStartOf(now)
  const [weekStart, setWeekStart] = useState(thisWeek)
  const [email, setEmail] = useState('')

  const { data: shares, error, isLoading } = useQuery({ queryKey: SHARES_KEY, queryFn: api.getShares })
  const refresh = () => queryClient.invalidateQueries({ queryKey: SHARES_KEY })
  const onError = (e: Error) => toast.error(e.message)

  const invite = useMutation({
    mutationFn: (value: string) => api.createShare(value),
    onSuccess: () => {
      setEmail('')
      toast.success('Invitation sent. They need to accept it before they can see anything.')
      void refresh()
    },
    onError,
  })
  const accept = useMutation({ mutationFn: api.acceptShare, onSuccess: () => void refresh(), onError })
  const remove = useMutation({ mutationFn: api.deleteShare, onSuccess: () => void refresh(), onError })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (email.trim()) invite.mutate(email.trim())
  }

  const invitations = shares?.incoming.filter((s) => s.status === 'pending') ?? []
  const friends = shares?.incoming.filter((s) => s.status === 'accepted') ?? []
  const range = `${format(weekStart, 'MMM d')} – ${format(addDays(weekStart, 6), 'MMM d, yyyy')}`

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Friends</h1>
        <p className="text-sm text-muted-foreground">
          See a short weekly summary from people who share with you: time per category and goal results. Event names, moods, and
          times are never shared.
        </p>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{online ? error.message : 'Friends are not available offline.'}</p>}

      {invitations.length > 0 && (
        <Section title="Invitations">
          <ul className="space-y-2">
            {invitations.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  <strong>{s.email}</strong> wants to share their week with you
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button size="xs" disabled={accept.isPending} onClick={() => accept.mutate(s.id)}>
                    Accept
                  </Button>
                  <Button size="xs" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(s.id)}>
                    Decline
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {shares && (
        <>
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              <ChevronLeft />
            </Button>
            <div className="text-center">
              <div className="text-sm font-medium">{range}</div>
              {weekStart >= thisWeek && <div className="text-xs text-muted-foreground">Week in progress, so far</div>}
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next week"
              disabled={weekStart >= thisWeek}
              onClick={() => setWeekStart(addDays(weekStart, 7))}
            >
              <ChevronRight />
            </Button>
          </div>

          {friends.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No one is sharing with you yet. Ask a friend to share their week with your email address, and it will show up here
              once you accept.
            </p>
          ) : (
            friends.map((s) => <FriendCard key={s.id} share={s} weekStart={weekStart} onLeave={() => remove.mutate(s.id)} />)
          )}
        </>
      )}

      <Section title="Share your week">
        <form onSubmit={submit} className="flex gap-2">
          <Input
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="friend@example.com"
            aria-label="Friend's email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" disabled={!online || invite.isPending || !email.trim()}>
            Share
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          They see your time per category and goal results for each week, only after they accept. You can stop sharing any time.
        </p>
        {shares && shares.outgoing.length > 0 && (
          <ul className="divide-y">
            {shares.outgoing.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                <span className="min-w-0 truncate">
                  {s.email}
                  <span className="text-xs text-muted-foreground"> · {s.status === 'accepted' ? 'Sharing' : 'Waiting for them to accept'}</span>
                </span>
                <Button size="xs" variant="outline" disabled={remove.isPending} onClick={() => {
                    if (s.status !== 'accepted' || window.confirm(`Stop sharing your week with ${s.email}? They won't be able to see it anymore.`)) {
                      remove.mutate(s.id)
                    }
                  }}
                >
                  {s.status === 'accepted' ? 'Stop sharing' : 'Cancel'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
