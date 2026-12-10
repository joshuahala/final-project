import { format } from 'date-fns'

/** The five moods, from rough to great. The number is what is stored. */
export const MOODS = [
  { value: 1, emoji: '😞', label: 'Rough', tint: 'bg-red-500/20' },
  { value: 2, emoji: '🙁', label: 'Meh', tint: 'bg-orange-500/20' },
  { value: 3, emoji: '😐', label: 'Okay', tint: 'bg-yellow-500/20' },
  { value: 4, emoji: '🙂', label: 'Good', tint: 'bg-lime-500/20' },
  { value: 5, emoji: '😄', label: 'Great', tint: 'bg-green-500/20' },
] as const

export function moodFor(value: number | null | undefined) {
  return MOODS.find((m) => m.value === value)
}

/** The local calendar date as yyyy-MM-dd, which is how a day is stored. */
export function dayKey(day: Date): string {
  return format(day, 'yyyy-MM-dd')
}
