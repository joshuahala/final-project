import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut, Settings, Tags, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AccountDialog } from '@/components/AccountDialog'
import { CategoriesDialog } from '@/components/CategoriesDialog'
import { outbox } from '@/lib/outbox'
import { useUser } from '@/lib/session'
import { signOutAndWipe } from '@/lib/wipeDevice'

export function SettingsMenu() {
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const queryClient = useQueryClient()
  const user = useUser()

  async function logOut() {
    const waiting = outbox.getAll().length
    if (
      waiting > 0 &&
      !window.confirm(
        `${waiting} change${waiting === 1 ? ' hasn' : 's haven'}'t synced yet. Logging out will discard ${waiting === 1 ? 'it' : 'them'}. Log out anyway?`,
      )
    ) {
      return
    }
    await signOutAndWipe(queryClient)
  }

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
          <DropdownMenuSeparator />
          <p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{user?.email}</p>
          <DropdownMenuItem onClick={() => setAccountOpen(true)}>
            <UserRound /> Account
          </DropdownMenuItem>
          <DropdownMenuItem onClick={logOut}>
            <LogOut /> Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </>
  )
}
