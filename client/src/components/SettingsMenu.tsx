import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, Settings, Tags } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CategoriesDialog } from '@/components/CategoriesDialog'
import { api, auth } from '@/lib/api'
import { outbox } from '@/lib/outbox'
import { persister } from '@/lib/persist'

export function SettingsMenu() {
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const queryClient = useQueryClient()
  // Already loaded by AuthGate. Tells us whether this server requires a login.
  const session = useQuery({
    queryKey: ['session'],
    queryFn: api.getSession,
    staleTime: Infinity,
    networkMode: 'always',
  })
  // Offline the session check can fail; a saved login still means this server needs one.
  const authRequired = session.data?.authRequired ?? Boolean(auth.getToken())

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
    auth.clear()
    // Don't leave this person's events or unsynced changes on the device.
    await outbox.clear()
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
    await persister.removeClient()
    queryClient.invalidateQueries({ queryKey: ['session'] })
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
          {authRequired && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={logOut}>
                <LogOut /> Log out
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
    </>
  )
}
