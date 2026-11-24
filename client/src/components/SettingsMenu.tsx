import { useState } from 'react'
import { Settings, Tags } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CategoriesDialog } from '@/components/CategoriesDialog'

export function SettingsMenu() {
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Settings" />}>
          <Settings />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setCategoriesOpen(true)}>
            <Tags /> Categories
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
    </>
  )
}
