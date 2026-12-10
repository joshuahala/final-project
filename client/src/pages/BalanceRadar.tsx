import { OfflineNotice } from '@/components/OfflineNotice'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { subDays } from 'date-fns'
import { ChevronLeft } from 'lucide-react'
import { useAllEvents, useCategories } from '@/lib/eventStats'
import { categoryStyle } from '@/lib/categories'
import { formatDuration } from '@/lib/time'
import { cn } from '@/lib/utils'

const RANGES = [
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: 'All time', days: 0 },
]

// Every minute in a weighted category counts this many times on the radar (default 1).
const CATEGORY_WEIGHTS: Record<string, number> = {
  Spiritual: 2,
}

const SIZE = 360
const CENTER = SIZE / 2
const RADIUS = 110
const RINGS = 4
const PAD = 70 // extra horizontal room so side labels aren't clipped

function point(index: number, count: number, fraction: number, radius = RADIUS) {
  const angle = (Math.PI * 2 * index) / count - Math.PI / 2
  return { x: CENTER + Math.cos(angle) * radius * fraction, y: CENTER + Math.sin(angle) * radius * fraction }
}

export default function BalanceRadar() {
  const [days, setDays] = useState(30)
  const { data: events, isLoading, error, unavailableOffline } = useAllEvents()
  const { data: categories = [] } = useCategories()

  const since = days ? subDays(new Date(), days) : null
  const minutesBy = new Map<number, number>()
  for (const e of events ?? []) {
    if (since && new Date(e.start_time) < since) continue
    minutesBy.set(e.category_id, (minutesBy.get(e.category_id) ?? 0) + e.duration)
  }
  const total = [...minutesBy.values()].reduce((a, b) => a + b, 0)
  // Weighted minutes drive the radar shape only; the list below shows real time.
  const weighted = (c: { id: number; description: string }) =>
    (minutesBy.get(c.id) ?? 0) * (CATEGORY_WEIGHTS[c.description] ?? 1)
  const weightedTotal = categories.reduce((sum, c) => sum + weighted(c), 0)
  const rows = categories.map((c) => {
    const minutes = minutesBy.get(c.id) ?? 0
    return {
      category: c,
      minutes,
      realShare: total ? minutes / total : 0,
      share: weightedTotal ? weighted(c) / weightedTotal : 0,
    }
  })
  // Scale the chart so the biggest category reaches the outer ring (at least 25%)
  const maxShare = Math.max(0.25, ...rows.map((r) => r.share))
  const n = rows.length

  const polygon = rows.map((r, i) => point(i, n, r.share / maxShare))
  const pointsAttr = polygon.map((p) => `${p.x},${p.y}`).join(' ')

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Balance Radar</h1>
        <p className="text-sm text-muted-foreground">Share of your time in each category. A round shape means a balanced life.</p>
      </div>

      <div className="flex gap-1">
        {RANGES.map((r) => (
          <button
            key={r.label}
            onClick={() => setDays(r.days)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm transition',
              days === r.days ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {unavailableOffline && <OfflineNotice />}
      {events && n < 3 && (
        <p className="text-sm text-muted-foreground">Add at least 3 categories to see a radar chart.</p>
      )}
      {events && n >= 3 && total === 0 && (
        <p className="text-sm text-muted-foreground">
          No events in this time range. Log some on the <Link to="/" className="underline underline-offset-2">Today tab</Link> and your balance across categories will show up here.
        </p>
      )}

      {events && n >= 3 && total > 0 && (
        <>
          <div className="rounded-lg border p-2">
            <svg viewBox={`-${PAD} 0 ${SIZE + PAD * 2} ${SIZE}`} className="mx-auto w-full max-w-lg overflow-visible">
              {/* Grid rings */}
              {Array.from({ length: RINGS }, (_, r) => {
                const f = (r + 1) / RINGS
                const pts = rows.map((_, i) => point(i, n, f)).map((p) => `${p.x},${p.y}`).join(' ')
                return <polygon key={r} points={pts} className="fill-none stroke-border" />
              })}
              {/* Axes */}
              {rows.map((_, i) => {
                const p = point(i, n, 1)
                return <line key={i} x1={CENTER} y1={CENTER} x2={p.x} y2={p.y} className="stroke-border" />
              })}
              {/* Data */}
              <polygon points={pointsAttr} className="fill-primary/20 stroke-primary" strokeWidth={2} strokeLinejoin="round" />
              {rows.map((r, i) => (
                <circle key={r.category.id} cx={polygon[i].x} cy={polygon[i].y} r={4} fill={categoryStyle(r.category.color).hex} />
              ))}
              {/* Labels */}
              {rows.map((r, i) => {
                const p = point(i, n, 1, RADIUS + 22)
                const anchor = p.x < CENTER - 5 ? 'end' : p.x > CENTER + 5 ? 'start' : 'middle'
                return (
                  <text
                    key={r.category.id}
                    x={p.x}
                    y={p.y}
                    textAnchor={anchor}
                    dominantBaseline="middle"
                    className="fill-foreground text-[11px]"
                  >
                    {r.category.description}
                  </text>
                )
              })}
            </svg>
            <p className="pb-2 text-center text-xs text-muted-foreground">
              Outer ring = {Math.round(maxShare * 100)}% of your weighted time
              {Object.entries(CATEGORY_WEIGHTS).map(([name, w]) => ` · ${name} counts ${w}×`)}
            </p>
          </div>

          <ul className="divide-y rounded-lg border">
            {[...rows]
              .sort((a, b) => b.minutes - a.minutes)
              .map((r) => (
                <li key={r.category.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <span className={cn('size-2.5 rounded-full', categoryStyle(r.category.color).dot)} />
                    {r.category.description}
                  </span>
                  <span className="text-muted-foreground">
                    {formatDuration(r.minutes)} · {Math.round(r.realShare * 100)}%
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  )
}
