import { useMemo, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { Check, ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { CategoryRows } from '@/components/CategoryBreakdown'
import { OfflineNotice } from '@/components/OfflineNotice'
import { WeekChart } from '@/components/WeekChart'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { categoryStyle } from '@/lib/categories'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import { describeAmount, weekStartOf } from '@/lib/goals'
import { dayKey, moodFor } from '@/lib/mood'
import { formatDuration } from '@/lib/time'
import { useGoals, useNow } from '@/lib/useGoals'
import { useOnline } from '@/lib/useOnline'
import { cn } from '@/lib/utils'
import { buildWeeklyReport, formatDelta, reportFacts, type WeeklyReport } from '@/lib/weeklyReport'

/** Sunday shows the week that is ending; any other day shows the last finished week. */
function defaultWeek(now: Date): Date {
  const start = weekStartOf(now)
  return now.getDay() === 0 ? start : addDays(start, -7)
}

function parseWeek(value: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : weekStartOf(date)
}

/** "+1h 5m vs last week", in a quiet colour: more or less time isn't good or bad by itself. */
function Delta({ minutes, label = ' vs last week' }: { minutes: number; label?: string }) {
  return (
    <span className="text-xs text-muted-foreground">
      {' '}
      · {formatDelta(minutes)}
      {label}
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  )
}

// --- AI summary -------------------------------------------------------------------------------
// One request per tap, kept on this device, so opening the report again (or offline) is free.

const summaryKey = (week: Date) => `weekly-summary:${dayKey(week)}`

function loadSummary(week: Date): string | null {
  try {
    return localStorage.getItem(summaryKey(week))
  } catch {
    return null
  }
}

function Summary({ report, categoryName }: { report: WeeklyReport; categoryName: (id: number) => string }) {
  const online = useOnline()
  const key = summaryKey(report.weekStart)
  const { data: saved, refetch } = useQuery({ queryKey: ['weekly-summary', key], queryFn: () => loadSummary(report.weekStart), staleTime: Infinity })
  const write = useMutation({
    mutationFn: () => api.weeklySummary(reportFacts(report, categoryName)),
    onSuccess: ({ summary }) => {
      try {
        localStorage.setItem(key, summary)
      } catch {
        // Storage full or blocked: the summary still shows this time.
      }
      void refetch()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const text = write.data?.summary ?? saved

  if (report.totalMinutes === 0) return null
  return (
    <section className="space-y-2 rounded-lg border bg-muted/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Sparkles className="size-4 text-muted-foreground" /> Summary
        </h2>
        <Button size="xs" variant="ghost" disabled={!online || write.isPending} onClick={() => write.mutate()}>
          {write.isPending ? 'Writing…' : text ? 'Rewrite' : 'Write summary'}
        </Button>
      </div>
      {text ? (
        <p className="whitespace-pre-line text-sm">{text}</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          {online ? 'Get a short written recap of this week and one idea for next week.' : 'Connect to the internet to write a summary.'}
        </p>
      )}
    </section>
  )
}

// --- Page -------------------------------------------------------------------------------------

export default function WeeklyReportPage() {
  const now = useNow()
  const [params, setParams] = useSearchParams()
  const weekStart = parseWeek(params.get('week')) ?? defaultWeek(now)
  const weekKey = dayKey(weekStart)
  const thisWeek = weekStartOf(now)

  const { data: events, isLoading, error, unavailableOffline } = useAllEvents()
  const { data: categories = [] } = useCategories()
  const goals = useGoals()
  const moods = useQuery({
    queryKey: ['mood', 'weekly', weekKey],
    // Twelve weeks of ratings, so the report can tell if some activity goes with better days.
    queryFn: () => api.getMoods(dayKey(addDays(weekStart, -84)), dayKey(addDays(weekStart, 6))),
  })

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const categoryName = (id: number) => categoryById.get(id)?.description ?? 'Unknown'

  const report = events
    ? buildWeeklyReport({
        events,
        categoryIds: categories.map((c) => c.id),
        goals: goals.data ?? [],
        moods: moods.data ?? [],
        weekStart,
        now,
      })
    : null

  const go = (week: Date) => setParams(dayKey(week) === dayKey(defaultWeek(now)) ? {} : { week: dayKey(week) }, { replace: true })
  const earliest = events?.length ? weekStartOf(new Date(Math.min(...events.map((e) => new Date(e.start_time).getTime())))) : null
  const canGoBack = earliest !== null && weekStart > earliest
  const canGoForward = weekStart < thisWeek

  const range = `${format(weekStart, 'MMM d')} – ${format(addDays(weekStart, 6), 'MMM d, yyyy')}`

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Weekly Report</h1>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="icon" aria-label="Previous week" disabled={!canGoBack} onClick={() => go(addDays(weekStart, -7))}>
          <ChevronLeft />
        </Button>
        <div className="text-center">
          <div className="text-sm font-medium">{range}</div>
          {report && !report.complete && <div className="text-xs text-muted-foreground">Week in progress, so far</div>}
        </div>
        <Button variant="outline" size="icon" aria-label="Next week" disabled={!canGoForward} onClick={() => go(addDays(weekStart, 7))}>
          <ChevronRight />
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {unavailableOffline && <OfflineNotice />}

      {report && report.totalMinutes === 0 && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Nothing was logged this week. Log a few events on the Today tab and they will show up here.
        </p>
      )}

      {report && <Summary key={weekKey} report={report} categoryName={categoryName} />}

      {report && report.totalMinutes > 0 && (
        <>
          <Section title="Time logged">
            <div>
              <span className="text-2xl font-semibold">{formatDuration(report.totalMinutes)}</span>
              {(report.prevTotalMinutes > 0 || report.totalMinutes > 0) && (
                <Delta minutes={report.totalMinutes - report.prevTotalMinutes} />
              )}
              <p className="text-sm text-muted-foreground">Logged on {report.loggedDays} of 7 days</p>
            </div>
            <CategoryRows
              minutes={new Map(report.categories.map((c) => [c.id, c.minutes]))}
              categoryById={categoryById}
              extra={(id) => {
                const c = report.categories.find((x) => x.id === id)!
                return <Delta minutes={c.minutes - c.prevMinutes} label="" />
              }}
            />
            {report.categories.some((c) => c.minutes === 0) && (
              <p className="text-xs text-muted-foreground">
                Not logged this week:{' '}
                {report.categories.filter((c) => c.minutes === 0).map((c) => `${categoryName(c.id)} (${formatDuration(c.prevMinutes)} last week)`).join(', ')}
              </p>
            )}
            <WeekChart day={weekStart} title="By day" markDay={false} />
          </Section>

          <Section title="Top events">
            <ol className="divide-y">
              {report.topEvents.map((e, i) => (
                <li key={e.key} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0">
                    <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                    <Link to={`/reports/events/${encodeURIComponent(e.key)}`} className="hover:underline">
                      {e.name}
                    </Link>
                    <span className="text-xs text-muted-foreground"> · {e.count} time{e.count === 1 ? '' : 's'}</span>
                  </span>
                  <span className="shrink-0">
                    {formatDuration(e.minutes)}
                    <Delta minutes={e.minutes - e.prevMinutes} label="" />
                  </span>
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Highlights">
            <ul className="list-inside list-disc space-y-1 text-sm">
              {report.busiestDay && (
                <li>
                  Busiest day: {format(report.busiestDay.date, 'EEEE')} ({formatDuration(report.busiestDay.minutes)})
                </li>
              )}
              {report.categories[0] && (
                <li>
                  Most time went to {categoryName(report.categories[0].id)} ({formatDuration(report.categories[0].minutes)})
                </li>
              )}
              {report.longestEvent && (
                <li>
                  Longest single event: {report.longestEvent.description.trim()} ({formatDuration(report.longestEvent.duration)} on{' '}
                  {format(new Date(report.longestEvent.start_time), 'EEEE')})
                </li>
              )}
              {report.newEventNames.length > 0 && (
                <li>
                  New this week: {report.newEventNames.slice(0, 5).join(', ')}
                  {report.newEventNames.length > 5 && ` and ${report.newEventNames.length - 5} more`}
                </li>
              )}
            </ul>
            <p className="text-xs text-muted-foreground">
              See the <Link to="/reports/balance" className="underline">Balance Radar</Link> for how this week's mix compares over a longer time.
            </p>
          </Section>

          {report.goals.length > 0 && (
            <Section title="Goals">
              <ul className="space-y-3">
                {report.goals.map((o) => (
                  <li key={o.goal.id}>
                    <Link to={`/reports/goals/${o.goal.id}`} className="flex items-start gap-3 rounded-md hover:bg-muted/50">
                      <span
                        className={cn(
                          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-white',
                          o.result.met ? 'bg-green-600' : 'bg-red-600',
                        )}
                      >
                        {o.result.met ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="flex items-center gap-2">
                          <span className={cn('size-2.5 rounded-full', categoryStyle(categoryById.get(o.goal.category_id)?.color).dot)} />
                          <span className="font-medium">{categoryName(o.goal.category_id)}</span>
                        </span>
                        <span className="block text-xs text-muted-foreground">{describeAmount(o.goal)}</span>
                        <span className="block text-muted-foreground">
                          {o.goal.period === 'day'
                            ? `${o.result.daysMet} of ${o.result.daysTotal} days ${o.result.met ? '· all met' : ''}`
                            : `${formatDuration(o.result.actual)} of ${formatDuration(o.result.target)}`}
                          {o.result.met && o.metStreak > 1 && ` · ${o.metStreak} weeks in a row`}
                          {!o.result.met && ` · ${Math.round(o.closeness * 100)}% of the way`}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {(() => {
                const missed = report.goals.filter((o) => !o.result.met).sort((a, b) => b.closeness - a.closeness)[0]
                return missed && missed.closeness >= 0.7 ? (
                  <p className="text-sm text-muted-foreground">
                    Closest miss: {categoryName(missed.goal.category_id)}, at {Math.round(missed.closeness * 100)}%.
                  </p>
                ) : null
              })()}
              {!report.complete && <p className="text-xs text-muted-foreground">The week isn't over, so some of these can still change.</p>}
            </Section>
          )}

          <Section title="Mood">
            {report.mood.rated === 0 ? (
              <p className="text-sm text-muted-foreground">
                No moods picked this week. Rate your day on the Today tab to see how the week felt.
              </p>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl">{moodFor(Math.round(report.mood.average!))?.emoji}</span>
                  <span className="text-sm">
                    {moodFor(Math.round(report.mood.average!))?.label} on average ({report.mood.average!.toFixed(1)} of 5)
                    {report.mood.prevAverage !== null && (
                      <span className="text-xs text-muted-foreground">
                        {' '}
                        · last week {report.mood.prevAverage.toFixed(1)}
                      </span>
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center">
                  {report.mood.days.map((d) => (
                    <div key={d.key} className={cn('rounded-md py-1.5', moodFor(d.mood)?.tint)}>
                      <div className="text-lg leading-6">{moodFor(d.mood)?.emoji ?? '–'}</div>
                      <div className="text-xs text-muted-foreground">{format(d.date, 'EEE')}</div>
                    </div>
                  ))}
                </div>
                <ul className="space-y-1 text-sm">
                  {report.mood.best && (
                    <li>
                      Best day: {format(report.mood.best.date, 'EEEE')} {moodFor(report.mood.best.mood)?.emoji}
                      {report.mood.best.topEvent && <span className="text-muted-foreground"> · mostly {report.mood.best.topEvent}</span>}
                    </li>
                  )}
                  {report.mood.worst && (
                    <li>
                      Toughest day: {format(report.mood.worst.date, 'EEEE')} {moodFor(report.mood.worst.mood)?.emoji}
                      {report.mood.worst.topEvent && <span className="text-muted-foreground"> · mostly {report.mood.worst.topEvent}</span>}
                    </li>
                  )}
                </ul>
              </>
            )}
            {report.moodInsight && (
              <p className="rounded-md bg-muted/50 p-3 text-sm">
                On days with an hour or more of <strong>{categoryName(report.moodInsight.categoryId)}</strong>, your mood averaged{' '}
                {report.moodInsight.withAverage.toFixed(1)}, compared with {report.moodInsight.withoutAverage.toFixed(1)} on other days (
                {report.moodInsight.withDays} and {report.moodInsight.withoutDays} days). That's a pattern in your data, not proof one causes the other.
              </p>
            )}
          </Section>

          {report.suggestions.length > 0 && (
            <Section title="For next week">
              <ul className="space-y-2 text-sm">
                {report.suggestions.map((s) => (
                  <li key={s.goal.id}>
                    {s.kind === 'raise' ? (
                      <>You've met your {categoryName(s.goal.category_id)} goal {s.weeks} weeks in a row. </>
                    ) : (
                      <>You've missed your {categoryName(s.goal.category_id)} goal {s.weeks} weeks in a row. </>
                    )}
                    <Link to={`/reports/goals/${s.goal.id}`} className="underline">
                      {s.kind === 'raise' ? 'Raise it?' : 'Lower it?'}
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  )
}
