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

export function SettingsMenu() {
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const queryClient = useQueryClient()
  // Already loaded by AuthGate. Tells us whether this server requires a login.
  const session = useQuery({ queryKey: ['session'], queryFn: api.getSession, staleTime: Infinity })

  function logOut() {
    auth.clear()
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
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
          {session.data?.authRequired && (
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
