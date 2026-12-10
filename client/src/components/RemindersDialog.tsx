import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, type ReminderSetting } from '@/lib/api'
import { isSubscribed, needsInstallForPush, pushSupported, subscribeThisDevice, unsubscribeThisDevice } from '@/lib/push'
import { useOnline } from '@/lib/useOnline'

type Props = { open: boolean; onOpenChange: (open: boolean) => void }

export function RemindersDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Evening reminder</DialogTitle>
          <DialogDescription>
            Get a notification on this device to log your day.
          </DialogDescription>
        </DialogHeader>
        {open && <ReminderSettings />}
      </DialogContent>
    </Dialog>
  )
}

function hourLabel(hour: number) {
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h}:00 ${hour < 12 ? 'AM' : 'PM'}`
}

function ReminderSettings() {
  const online = useOnline()
  const queryClient = useQueryClient()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const { data: setting, isPending, isError, error } = useQuery({ queryKey: ['reminder'], queryFn: api.getReminder })
  const [subscribed, setSubscribed] = useState<boolean | null>(null)

  useEffect(() => {
    void isSubscribed().then(setSubscribed, () => setSubscribed(false))
  }, [])

  const save = useMutation({
    mutationFn: async (next: { enabled: boolean; hour: number; skip_if_logged: boolean }) => {
      const input: ReminderSetting = { ...next, time_zone: timeZone }
      if (next.enabled) await subscribeThisDevice()
      const saved = await api.saveReminder(input)
      if (!next.enabled) await unsubscribeThisDevice()
      return saved
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(['reminder'], saved)
      setSubscribed(await isSubscribed())
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!pushSupported()) {
    return (
      <p className="text-sm text-muted-foreground">
        {needsInstallForPush()
          ? 'On iPhone, add Timefulness to your Home Screen first (Share, then Add to Home Screen), then open it from there.'
          : "This browser can't show notifications."}
      </p>
    )
  }
  if (isPending) return <p className="text-sm text-muted-foreground">Loading...</p>
  if (isError) return <p className="text-sm text-destructive">Couldn't load your reminder. {error.message}</p>

  const on = setting.enabled && subscribed === true
  const hour = setting.hour
  const skip = setting.skip_if_logged

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor="reminder-hour" className="text-sm font-medium">
          Remind me at
        </label>
        <select
          id="reminder-hour"
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={hour}
          disabled={!online || save.isPending}
          onChange={(e) => save.mutate({ enabled: setting.enabled, hour: Number(e.target.value), skip_if_logged: skip })}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">Your local time ({timeZone}). Reminders go out on the hour.</p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={skip}
          disabled={!online || save.isPending}
          onChange={(e) => save.mutate({ enabled: setting.enabled, hour, skip_if_logged: e.target.checked })}
        />
        <span>
          Skip the reminder if I already logged something today
          <span className="block text-xs text-muted-foreground">Uncheck to get it every day regardless.</span>
        </span>
      </label>
      {setting.enabled && subscribed === false && (
        <p className="text-xs text-muted-foreground">Reminders are on for your account but not on this device.</p>
      )}
      <Button
        variant={on ? 'outline' : 'default'}
        disabled={!online || save.isPending || subscribed === null}
        onClick={() => save.mutate({ enabled: !on, hour, skip_if_logged: skip })}
      >
        {save.isPending ? 'Saving...' : on ? 'Turn off on this device' : 'Turn on reminders'}
      </Button>
      {!online && <p className="text-xs text-muted-foreground">You need to be online.</p>}
    </div>
  )
}

