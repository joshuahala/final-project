// One fixed color per category, used for chips, bars, and charts.
type CategoryStyle = {
  hex: string // for charts
  dot: string // solid background (bars, dots)
  chip: string // selected chip / badge
}

const STYLES: Record<string, CategoryStyle> = {
  Spiritual: { hex: '#a855f7', dot: 'bg-purple-500', chip: 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-200' },
  Academic: { hex: '#3b82f6', dot: 'bg-blue-500', chip: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200' },
  Hobbies: { hex: '#f97316', dot: 'bg-orange-500', chip: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200' },
  Work: { hex: '#6b7280', dot: 'bg-gray-500', chip: 'bg-gray-200 text-gray-800 dark:bg-gray-500/20 dark:text-gray-200' },
  Recreation: { hex: '#eab308', dot: 'bg-yellow-500', chip: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-200' },
  Fitness: { hex: '#22c55e', dot: 'bg-green-500', chip: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200' },
}

const FALLBACK: CategoryStyle = {
  hex: '#94a3b8',
  dot: 'bg-slate-400',
  chip: 'bg-slate-100 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200',
}

export function categoryStyle(description: string | undefined): CategoryStyle {
  return (description && STYLES[description]) || FALLBACK
}
