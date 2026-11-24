import { format } from 'date-fns'

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

/** "2026-11-23" for a local date, for <input type="date"> */
export function toDateInput(d: Date): string {
  return format(d, 'yyyy-MM-dd')
}

/** "14:30" for a local time, for <input type="time"> */
export function toTimeInput(d: Date): string {
  return format(d, 'HH:mm')
}

/** Combine local date ("2026-11-23") and time ("14:30") into a Date in the local zone. */
export function fromInputs(date: string, time: string): Date {
  return new Date(`${date}T${time}`)
}

/** Current time rounded down to the nearest 15 minutes. */
export function nowRounded(): Date {
  const d = new Date()
  d.setMinutes(Math.floor(d.getMinutes() / 15) * 15, 0, 0)
  return d
}
