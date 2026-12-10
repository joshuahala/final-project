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
          <DialogTitle>Reminders</DialogTitle>
          <DialogDescription>
            Get a morning boost, an evening nudge to log your day, and a Sunday weekly report, on this device.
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
    mutationFn: async (next: Omit<ReminderSetting, 'time_zone'>) => {
      const input: ReminderSetting = { ...next, time_zone: timeZone }
      const anyOn = next.enabled || next.morning_enabled || next.weekly_enabled
      if (anyOn) await subscribeThisDevice()
      const saved = await api.saveReminder(input)
      if (!anyOn) await unsubscribeThisDevice()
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

  const change = (patch: Partial<Omit<ReminderSetting, 'time_zone'>>) =>
    save.mutate({
      enabled: setting.enabled,
      hour: setting.hour,
      skip_if_logged: setting.skip_if_logged,
      morning_enabled: setting.morning_enabled,
      morning_hour: setting.morning_hour,
      weekly_enabled: setting.weekly_enabled,
      weekly_hour: setting.weekly_hour,
      ...patch,
    })
  const busy = !online || save.isPending || subscribed === null
  const anyOn = setting.enabled || setting.morning_enabled || setting.weekly_enabled

  const hourSelect = (id: string, value: number, onPick: (h: number) => void) => (
    <select
      id={id}
      className="h-9 rounded-md border bg-background px-2 text-sm"
      value={value}
      disabled={busy}
      onChange={(e) => onPick(Number(e.target.value))}
    >
      {Array.from({ length: 24 }, (_, h) => (
        <option key={h} value={h}>
          {hourLabel(h)}
        </option>
      ))}
    </select>
  )

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={setting.morning_enabled}
            disabled={busy}
            onChange={(e) => change({ morning_enabled: e.target.checked })}
          />
          Morning reminder
        </label>
        <p className="text-xs text-muted-foreground">Have a good day and accomplish your goals.</p>
        {setting.morning_enabled && (
          <div className="grid gap-1.5">
            <label htmlFor="morning-hour" className="text-sm">Send at</label>
            {hourSelect('morning-hour', setting.morning_hour, (h) => change({ morning_hour: h }))}
          </div>
        )}
      </div>

      <div className="grid gap-1.5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={setting.enabled}
            disabled={busy}
            onChange={(e) => change({ enabled: e.target.checked })}
          />
          Evening reminder
        </label>
        <p className="text-xs text-muted-foreground">A nudge to log your day and pick a mood.</p>
        {setting.enabled && (
          <>
            <label htmlFor="reminder-hour" className="text-sm">Send at</label>
            {hourSelect('reminder-hour', setting.hour, (h) => change({ hour: h }))}
            <label className="mt-1 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={setting.skip_if_logged}
                disabled={busy}
                onChange={(e) => change({ skip_if_logged: e.target.checked })}
              />
              <span>
                Skip it if I already logged something today
                <span className="block text-xs text-muted-foreground">Uncheck to get it every day regardless.</span>
              </span>
            </label>
          </>
        )}
      </div>

      <div className="grid gap-1.5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={setting.weekly_enabled}
            disabled={busy}
            onChange={(e) => change({ weekly_enabled: e.target.checked })}
          />
          Weekly report
        </label>
        <p className="text-xs text-muted-foreground">On Sundays, your week in review: time, goals, and mood.</p>
        {setting.weekly_enabled && (
          <div className="grid gap-1.5">
            <label htmlFor="weekly-hour" className="text-sm">Send on Sunday at</label>
            {hourSelect('weekly-hour', setting.weekly_hour, (h) => change({ weekly_hour: h }))}
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">Your local time ({timeZone}). Reminders go out on the hour.</p>
      {anyOn && subscribed === false && (
        <p className="text-xs text-muted-foreground">Reminders are on for your account but not on this device.</p>
      )}
      {anyOn && (
        <Button variant="outline" disabled={busy} onClick={() => change({ enabled: false, morning_enabled: false, weekly_enabled: false })}>
          {save.isPending ? 'Saving...' : 'Turn off all reminders'}
        </Button>
      )}
      {!online && <p className="text-xs text-muted-foreground">You need to be online.</p>}
    </div>
  )
}
