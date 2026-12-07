import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { format, isValid, parse, startOfDay, startOfMonth } from 'date-fns'
import { Calendar } from '@/components/ui/calendar'
import { CategoryBreakdown } from '@/components/CategoryBreakdown'
import { DayView } from '@/components/DayView'
import { WeekChart } from '@/components/WeekChart'

const DATE_PARAM = 'yyyy-MM-dd'

/** Reads ?date=2026-11-20 as a local date. Falls back to today if missing or invalid. */
function parseDateParam(value: string | null): Date {
  if (value) {
    const parsed = parse(value, DATE_PARAM, new Date())
    if (isValid(parsed)) return startOfDay(parsed)
  }
  return startOfDay(new Date())
}

export default function History() {
  const [params, setParams] = useSearchParams()
  const selected = parseDateParam(params.get('date'))
  // The month the calendar is showing. It can differ from the selected day while browsing.
  const [month, setMonth] = useState(() => startOfMonth(selected))

  // Selecting a day puts it in the URL (so a refresh or shared link keeps it) and shows its month.
  function select(day: Date) {
    const d = startOfDay(day)
    setParams({ date: format(d, DATE_PARAM) }, { replace: true })
    setMonth(startOfMonth(d))
  }

  return (
    <div className="space-y-6">
      {/* Top section: calendar on the left, the day's category breakdown on the right.
          On narrow screens they stack. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <Calendar
          mode="single"
          required
          selected={selected}
          onSelect={(day) => select(day)}
          month={month}
          onMonthChange={setMonth}
          className="mx-auto shrink-0 rounded-lg border sm:mx-0 [--cell-size:--spacing(9)]"
        />
        <CategoryBreakdown day={selected} className="min-w-0 flex-1 rounded-lg border p-4" />
      </div>

      <WeekChart day={selected} className="rounded-lg border p-4" />

      <DayView
        day={selected}
        showSummary={false}
        heading={
          <>
            <h1 className="truncate text-xl font-semibold">{format(selected, 'EEEE')}</h1>
            <p className="text-sm text-muted-foreground">{format(selected, 'MMM d, yyyy')}</p>
          </>
        }
      />
    </div>
  )
}
