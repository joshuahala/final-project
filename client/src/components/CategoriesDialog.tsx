import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api, type Category } from '@/lib/api'
import { categoryStyle, PALETTE_NAMES } from '@/lib/categories'
import { useGoals } from '@/lib/useGoals'
import { useOnline } from '@/lib/useOnline'
import { cn } from '@/lib/utils'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function CategoriesDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Categories</DialogTitle>
          <DialogDescription>Add, rename, recolor, or delete categories.</DialogDescription>
        </DialogHeader>
        {open && <CategoryList />}
      </DialogContent>
    </Dialog>
  )
}

/** "new" = adding, a number = editing that category, null = nothing being edited. */
type Editing = 'new' | number | null

function CategoryList() {
  const { data: categories = [], isPending, isError, error } = useQuery({
    queryKey: ['categories'],
    queryFn: api.getCategories,
  })
  const queryClient = useQueryClient()
  const online = useOnline()
  const { data: goals = [] } = useGoals()
  const [editing, setEditing] = useState<Editing>(null)

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCategory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      queryClient.invalidateQueries({ queryKey: ['goals'] }) // a category's goal goes with it
      toast.success('Category deleted')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (isPending) return <p className="text-sm text-muted-foreground">Loading...</p>
  if (isError) return <p className="text-sm text-destructive">Couldn't load categories. {error.message}</p>

  return (
    <div className="grid gap-3">
      <ul className="grid max-h-80 gap-1 overflow-y-auto">
        {categories.map((c) =>
          editing === c.id ? (
            <li key={c.id}>
              <CategoryEditor category={c} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/50">
              <span className={cn('size-3 shrink-0 rounded-full', categoryStyle(c.color).dot)} />
              <span className="flex-1 truncate text-sm">{c.description}</span>
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.description}`} disabled={!online} onClick={() => setEditing(c.id)}>
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${c.description}`}
                disabled={remove.isPending || !online}
                onClick={() => {
                  const hasGoal = goals.some((g) => g.category_id === c.id)
                  const message = hasGoal
                    ? `Delete "${c.description}"? Its goal will be deleted too.`
                    : `Delete "${c.description}"?`
                  if (window.confirm(message)) remove.mutate(c.id)
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ),
        )}
      </ul>

      {editing === 'new' ? (
        <CategoryEditor onDone={() => setEditing(null)} />
      ) : (
        <Button variant="outline" disabled={!online} onClick={() => setEditing('new')}>
          <Plus /> Add category
        </Button>
      )}
      {!online && (
        <p className="text-xs text-muted-foreground">Categories can only be changed while online.</p>
      )}
    </div>
  )
}

function CategoryEditor({ category, onDone }: { category?: Category; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(category?.description ?? '')
  const [color, setColor] = useState(category?.color ?? 'blue')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const input = { description: name.trim(), color }
      return category ? api.updateCategory(category.id, input) : api.createCategory(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(category ? 'Category updated' : 'Category added')
      onDone()
    },
    onError: (e: Error) => setError(e.message),
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    // Stop the Enter key from also submitting an outer form (the event form).
    e.stopPropagation()
    setError(null)
    if (!name.trim()) return setError('Please enter a name.')
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="grid gap-2 rounded-lg border p-3">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Category name"
        maxLength={40}
        autoFocus
      />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
        {PALETTE_NAMES.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={color === p}
            aria-label={p}
            onClick={() => setColor(p)}
            className={cn(
              'flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition',
              categoryStyle(p).dot,
              color === p && 'ring-2 ring-foreground',
            )}
          >
            {color === p && <Check className="size-3.5 text-white" />}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone} disabled={save.isPending}>
          <X /> Cancel
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </form>
  )
}
