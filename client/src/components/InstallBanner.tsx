import { useState } from 'react'
import { Smartphone, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InstallDialog } from '@/components/InstallSteps'
import { useInstall } from '@/lib/install'
import { useOnboarding } from '@/lib/onboarding'

/**
 * A reminder to add the app to the home screen. It waits until the welcome tour has been dealt with,
 * and comes back every so often until the app is installed (or it has been dismissed a few times).
 */
export function InstallBanner() {
  const { ready, state } = useOnboarding()
  const { bannerDue, canPrompt, promptInstall, dismissBanner } = useInstall()
  const [stepsOpen, setStepsOpen] = useState(false)

  if (!ready || !state.tourSeen || !bannerDue) return null

  return (
    <div className="border-b bg-muted/50">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2 text-sm">
        <Smartphone className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Add Timefulness to your home screen for one-tap logging.</span>
        <Button size="sm" onClick={() => (canPrompt ? void promptInstall() : setStepsOpen(true))}>
          {canPrompt ? 'Install' : 'Show me how'}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismissBanner}>
          <X />
        </Button>
      </div>
      <InstallDialog open={stepsOpen} onOpenChange={setStepsOpen} />
    </div>
  )
}
