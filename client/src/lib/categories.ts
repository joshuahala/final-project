// Categories store a palette name (e.g. "purple"). This file maps it to styles.
type CategoryStyle = {
  hex: string // for charts
  dot: string // solid background (bars, dots)
  chip: string // selected chip / badge
}

export const PALETTE: Record<string, CategoryStyle> = {
  purple: { hex: '#a855f7', dot: 'bg-purple-500', chip: 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-200' },
  blue: { hex: '#3b82f6', dot: 'bg-blue-500', chip: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200' },
  orange: { hex: '#f97316', dot: 'bg-orange-500', chip: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200' },
  gray: { hex: '#6b7280', dot: 'bg-gray-500', chip: 'bg-gray-200 text-gray-800 dark:bg-gray-500/20 dark:text-gray-200' },
  yellow: { hex: '#eab308', dot: 'bg-yellow-500', chip: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-200' },
  green: { hex: '#22c55e', dot: 'bg-green-500', chip: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200' },
  teal: { hex: '#14b8a6', dot: 'bg-teal-500', chip: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200' },
  indigo: { hex: '#6366f1', dot: 'bg-indigo-500', chip: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200' },
  pink: { hex: '#ec4899', dot: 'bg-pink-500', chip: 'bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200' },
  red: { hex: '#ef4444', dot: 'bg-red-500', chip: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200' },
  slate: { hex: '#94a3b8', dot: 'bg-slate-400', chip: 'bg-slate-100 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200' },
}

export const PALETTE_NAMES = Object.keys(PALETTE)

export function categoryStyle(color: string | undefined): CategoryStyle {
  return (color && PALETTE[color]) || PALETTE.slate
}
