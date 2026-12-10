import { format } from 'date-fns'

/** The five moods, from rough to great. The number is what is stored. */
export const MOODS = [
  { value: 1, emoji: '😞', label: 'Rough' },
  { value: 2, emoji: '🙁', label: 'Meh' },
  { value: 3, emoji: '😐', label: 'Okay' },
  { value: 4, emoji: '🙂', label: 'Good' },
  { value: 5, emoji: '😄', label: 'Great' },
] as const

export function moodFor(value: number | null | undefined) {
  return MOODS.find((m) => m.value === value)
}

/** The local calendar date as yyyy-MM-dd, which is how a day is stored. */
export function dayKey(day: Date): string {
  return format(day, 'yyyy-MM-dd')
}
