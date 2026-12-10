import { useState } from 'react'
import { addDays, format, isToday, startOfDay } from 'date-fns'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AiLogDialog } from '@/components/AiLogDialog'
import { useDayData } from '@/lib/useDayData'
import { useOnline } from '@/lib/useOnline'
import { DayView } from '@/components/DayView'
import { GettingStarted } from '@/components/GettingStarted'
import { TodayGoals } from '@/components/TodayGoals'

export default function Today() {
  const [day, setDay] = useState(() => startOfDay(new Date()))
  const [aiOpen, setAiOpen] = useState(false)
  const { categories } = useDayData(day)
  const online = useOnline()

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">{isToday(day) ? 'Today' : format(day, 'EEEE')}</h1>
          <p className="text-sm text-muted-foreground">{format(day, 'EEE, MMM d, yyyy')}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" disabled={isToday(day)} onClick={() => setDay(startOfDay(new Date()))}>
            Today
          </Button>
          <Button variant="outline" size="icon" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>

      {isToday(day) && (
        <GettingStarted onLogWithAi={() => setAiOpen(true)} canUseAi={categories.length > 0 && online} />
      )}
      {isToday(day) && <TodayGoals />}

      <DayView
        day={day}
        moodFromLink
        actions={
          <Button
            variant="outline"
            onClick={() => setAiOpen(true)}
            disabled={categories.length === 0 || !online}
            title={online ? undefined : 'AI logging needs an internet connection'}
            className="shrink-0"
          >
            <Sparkles /> Log with AI
          </Button>
        }
      />
      <AiLogDialog open={aiOpen} onOpenChange={setAiOpen} categories={categories} />
    </div>
  )
}
