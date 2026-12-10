import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { addMonths, eachDayOfInterval, endOfMonth, format, isSameDay, startOfMonth } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { OfflineNotice } from '@/components/OfflineNotice'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { dayKey, moodFor, MOODS } from '@/lib/mood'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function MoodCalendar() {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const first = startOfMonth(month)
  const last = endOfMonth(month)
  const from = dayKey(first)
  const to = dayKey(last)

  const { data, isPending, isError, fetchStatus } = useQuery({
    queryKey: ['mood', 'month', from],
    queryFn: () => api.getMoods(from, to),
  })
  const moodByDay = new Map((data ?? []).map((m) => [m.day, m.mood]))
  const days = eachDayOfInterval({ start: first, end: last })
  const today = new Date()

  const counts = MOODS.map((m) => ({ ...m, count: (data ?? []).filter((d) => d.mood === m.value).length }))
  const rated = data?.length ?? 0
  const average = rated ? data!.reduce((sum, d) => sum + d.mood, 0) / rated : null
  const averageMood = average === null ? undefined : moodFor(Math.round(average))

  return (
    <div className="space-y-6">
      <div>
        <Link to="/reports" className="mb-1 inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Mood Calendar</h1>
      </div>

      <div className="flex items-center justify-between">
        <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronLeft />
        </Button>
        <h2 className="font-medium">{format(month, 'MMMM yyyy')}</h2>
        <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronRight />
        </Button>
      </div>

      {isPending && fetchStatus === 'paused' ? (
        <OfflineNotice what="This month" />
      ) : isError ? (
        <p className="text-sm text-destructive">Couldn't load moods.</p>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((d) => (
              <div key={d} className="pb-1 text-xs text-muted-foreground">
                {d}
              </div>
            ))}
            {Array.from({ length: first.getDay() }, (_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {days.map((day) => {
              const mood = moodFor(moodByDay.get(dayKey(day)))
              return (
                <Link
                  key={day.toISOString()}
                  to={`/history?date=${dayKey(day)}`}
                  title={mood ? `${format(day, 'MMM d')}: ${mood.label}` : format(day, 'MMM d')}
                  className={cn(
                    'flex aspect-square flex-col items-center justify-center rounded-lg border text-xs transition hover:border-foreground/50',
                    mood?.tint,
                    isSameDay(day, today) && 'border-foreground',
                    day > today && 'opacity-40',
                  )}
                >
                  <span className="text-muted-foreground">{day.getDate()}</span>
                  <span className="text-xl leading-none sm:text-2xl">{mood?.emoji ?? ''}</span>
                </Link>
              )
            })}
          </div>

          <div className="space-y-2 rounded-lg border p-4">
            {rated === 0 ? (
              <p className="text-sm text-muted-foreground">
                No moods set this month yet. Rate your day on the <Link to="/" className="underline underline-offset-2">Today tab</Link> and the calendar will fill in.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  {rated} {rated === 1 ? 'day' : 'days'} rated
                  {averageMood && (
                    <>
                      {' · average '}
                      <span className="font-medium">
                        {averageMood.emoji} {average!.toFixed(1)}
                      </span>
                    </>
                  )}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  {counts.map((m) => (
                    <span key={m.value}>
                      {m.emoji} {m.count}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
