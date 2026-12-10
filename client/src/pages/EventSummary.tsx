import { Button } from '@/components/ui/button'
import { OfflineNotice } from '@/components/OfflineNotice'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, addWeeks, format, isSameDay, startOfWeek } from 'date-fns'
import { MergeNamesDialog } from '@/components/MergeNamesDialog'
import { api } from '@/lib/api'
import { findMergeCandidates, pairKey, withoutIgnored } from '@/lib/similarNames'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Minus, Trophy } from 'lucide-react'
import { dailyMinutes, dominantCategoryId, eventKey, summarizeEvent, useAllEvents, useCategories } from '@/lib/eventStats'
import { categoryStyle } from '@/lib/categories'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-sm text-muted-foreground">{label}</div>
    </div>
  )
}

const HEATMAP_WEEKS = 26
/** Weeks shown on phones, so the heatmap fits without scrolling. */
const MOBILE_WEEKS = 15

function Heatmap({ daily, dotClass }: { daily: Map<string, number>; dotClass: string }) {
  const today = new Date()
  const start = addWeeks(startOfWeek(today, { weekStartsOn: 1 }), -(HEATMAP_WEEKS - 1))
  const weeks = Array.from({ length: HEATMAP_WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)),
  )
  const max = Math.max(...daily.values(), 1)

  return (
    <div className="h-full rounded-lg border p-4">
      <div className="sm:overflow-x-auto">
        <div className="flex gap-1">
          <div className="hidden flex-col gap-1 pr-1 text-[10px] leading-3 text-muted-foreground sm:flex">
            {['Mon', '', 'Wed', '', 'Fri', '', ''].map((l, i) => (
              <div key={i} className="h-3">{l}</div>
            ))}
          </div>
          {weeks.map((days, w) => (
            <div
              key={w}
              // On phones: show only the newest weeks and stretch cells to fit the width
              className={cn(
                'min-w-0 flex-1 flex-col gap-1 sm:flex-none',
                w < HEATMAP_WEEKS - MOBILE_WEEKS ? 'hidden sm:flex' : 'flex',
              )}
            >
              {days.map((day) => {
                const minutes = daily.get(format(day, 'yyyy-MM-dd')) ?? 0
                const future = day > today
                return (
                  <div
                    key={day.toISOString()}
                    title={`${format(day, 'EEE, MMM d, yyyy')}: ${minutes > 0 ? formatDuration(minutes) : 'no time'}`}
                    className={cn('aspect-square w-full rounded-sm sm:size-3', minutes > 0 ? dotClass : 'bg-muted', future && 'invisible')}
                    style={minutes > 0 ? { opacity: 0.3 + 0.7 * (minutes / max) } : undefined}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function EventSummary() {
  const { name = '' } = useParams()
  const { data, isLoading, error, unavailableOffline } = useAllEvents()
  const { data: categories = [] } = useCategories()
  const key = name.trim().toLowerCase()
  const [weekOffset, setWeekOffset] = useState(0)
  const navigate = useNavigate()
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeDismissed, setMergeDismissed] = useState(false)
  const { data: ignoredPairs } = useQuery({ queryKey: ['ignored-names'], queryFn: api.getIgnoredNamePairs })
  const candidates = useMemo(() => {
    if (!data) return null
    const ignored = new Set((ignoredPairs ?? []).map((p) => pairKey(p.name_a, p.name_b)))
    return withoutIgnored(findMergeCandidates(data, name), name, ignored)
  }, [data, name, ignoredPairs])
  const canMerge = candidates !== null && candidates.own.length > 0 && (candidates.similar.length > 0 || candidates.own.length > 1)
  const summary = data ? summarizeEvent(data, key, addWeeks(new Date(), weekOffset)) : null
  const weekStart = startOfWeek(addWeeks(new Date(), weekOffset), { weekStartsOn: 1 })
  const weekLabel =
    weekOffset === 0 ? 'This week' : `${format(weekStart, 'MMM d')} – ${format(addDays(weekStart, 6), 'MMM d')}`
  const category = data
    ? categories.find((c) => c.id === dominantCategoryId(data.filter((e) => eventKey(e.description) === key)))
    : undefined
  const style = categoryStyle(category?.color)
  const weekTotal = summary ? summary.week.reduce((s, d) => s + d.minutes, 0) : 0
  const change =
    summary && summary.prevWeekMinutes > 0
      ? ((weekTotal - summary.prevWeekMinutes) / summary.prevWeekMinutes) * 100
      : null
  const max = summary ? Math.max(...summary.week.map((d) => d.minutes), 1) : 1

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/reports/events" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" /> All events
          </Link>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <span className={cn('size-3 shrink-0 rounded-full', style.dot)} />
            <span className="truncate">{summary?.name ?? name}</span>
          </h1>
          {category && (
            <span className={cn('mt-1 inline-block rounded-full px-2 py-0.5 text-xs', style.chip)}>
              {category.description}
            </span>
          )}
        </div>
        {summary && summary.rank <= 5 && (
          <div className={cn('flex shrink-0 flex-col items-center rounded-xl px-3 py-2 text-center', style.chip)}>
            <div className="flex items-center gap-1 text-2xl font-bold leading-none">
              <Trophy className="size-5" />#{summary.rank}
            </div>
            <div className="mt-1 text-[11px] leading-tight opacity-80">
              Top 5 event
              <br />
              by total time
            </div>
          </div>
        )}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {unavailableOffline && <OfflineNotice />}
      {data && !summary && <p className="text-sm text-muted-foreground">No events found with this name.</p>}

      {canMerge && candidates && !mergeDismissed && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <span className="min-w-0 flex-1">
            Similar event names found:{' '}
            <span className="font-medium">
              {[...candidates.own.slice(1), ...candidates.similar].map((n) => n.name).join(', ')}
            </span>
            . Make them the same?
          </span>
          <Button size="sm" onClick={() => setMergeOpen(true)}>
            Review
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMergeDismissed(true)}>
            Not now
          </Button>
        </div>
      )}
      {candidates && (
        <MergeNamesDialog
          open={mergeOpen}
          onOpenChange={setMergeOpen}
          candidates={candidates}
          onMerged={(newName) => navigate(`/reports/events/${encodeURIComponent(newName.trim().toLowerCase())}`, { replace: true })}
        />
      )}

      {summary && (
        <>
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="grid shrink-0 grid-cols-2 divide-x rounded-lg border md:w-40 md:grid-cols-1 md:divide-x-0 md:divide-y">
              {[
                { label: 'Current streak', days: summary.currentStreak },
                { label: 'Longest streak', days: summary.longestStreak },
              ].map(({ label, days }) => (
                <div key={label} className="flex flex-col justify-center p-4">
                  <div className="text-2xl font-semibold">
                    {days} <span className="text-sm font-normal text-muted-foreground">{days === 1 ? 'day' : 'days'}</span>
                  </div>
                  <div className="text-sm text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <Heatmap daily={dailyMinutes(data!, key)} dotClass={style.dot} />
            </div>
          </div>

          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">{weekLabel}</h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Previous week"
                  className="rounded p-1 hover:bg-muted"
                  onClick={() => setWeekOffset((o) => o - 1)}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next week"
                  className="rounded p-1 hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent"
                  disabled={weekOffset >= 0}
                  onClick={() => setWeekOffset((o) => o + 1)}
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-x-2 text-sm">
              <span>{formatDuration(weekTotal)} total</span>
              {change === null ? (
                <span className="text-muted-foreground">
                  {weekTotal > 0 ? 'no time previous week' : 'no time this week or previous'}
                </span>
              ) : (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5',
                    change > 0 ? 'text-green-600' : change < 0 ? 'text-red-600' : 'text-muted-foreground',
                  )}
                >
                  {change > 0 ? <ArrowUp className="size-4" /> : change < 0 ? <ArrowDown className="size-4" /> : <Minus className="size-4" />}
                  {Math.abs(Math.round(change))}%
                  <span className="text-muted-foreground"> vs previous week</span>
                </span>
              )}
            </div>
            <div className="flex h-40 items-end gap-2">
              {summary.week.map(({ day, minutes }) => (
                <div key={day.toISOString()} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-xs text-muted-foreground">{minutes > 0 ? formatDuration(minutes) : ''}</span>
                  <div
                    className={cn('w-full rounded-t', style.dot)}
                    style={{ height: `${(minutes / max) * 100}%`, minHeight: minutes > 0 ? 4 : 0 }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              {summary.week.map(({ day }) => (
                <div
                  key={day.toISOString()}
                  className={cn(
                    'flex-1 text-center text-xs text-muted-foreground',
                    isSameDay(day, new Date()) && 'font-semibold text-foreground',
                  )}
                >
                  {format(day, 'EEE')}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Total time" value={formatDuration(summary.totalMinutes)} />
            <Stat label="Average" value={formatDuration(summary.avgMinutes)} />
            <Stat label="Times completed" value={summary.count} />
            <Stat label="Favorite time of day" value={summary.favoriteTimeOfDay} />
          </div>
        </>
      )}
    </div>
  )
}
