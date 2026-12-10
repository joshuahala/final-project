import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, CircleHelp, Download, LogOut, Monitor, Moon, Settings, Sun, Tags, UserRound } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AccountDialog } from '@/components/AccountDialog'
import { InstallDialog } from '@/components/InstallSteps'
import { useInstall } from '@/lib/install'
import { CategoriesDialog } from '@/components/CategoriesDialog'
import { RemindersDialog } from '@/components/RemindersDialog'
import { outbox } from '@/lib/outbox'
import { replayTour } from '@/lib/onboarding'
import { useUser } from '@/lib/session'
import { signOutAndWipe } from '@/lib/wipeDevice'

const themes = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
]

/** Light, dark, or follow the device. Remembered on this device. */
function ThemePicker() {
  const { theme = 'system', setTheme } = useTheme()
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
        {themes.map(({ value, label, icon: Icon }) => (
          <DropdownMenuRadioItem key={value} value={value}>
            <Icon /> {label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  )
}

export function SettingsMenu() {
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [remindersOpen, setRemindersOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const { available: canInstall } = useInstall()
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
          <DropdownMenuItem onClick={() => setRemindersOpen(true)}>
            <Bell /> Reminders
          </DropdownMenuItem>
          <DropdownMenuItem onClick={replayTour}>
            <CircleHelp /> Take the tour
          </DropdownMenuItem>
          {canInstall && (
            <DropdownMenuItem onClick={() => setInstallOpen(true)}>
              <Download /> Add to home screen
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <ThemePicker />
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
      <RemindersDialog open={remindersOpen} onOpenChange={setRemindersOpen} />
      <InstallDialog open={installOpen} onOpenChange={setInstallOpen} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </>
  )
}
