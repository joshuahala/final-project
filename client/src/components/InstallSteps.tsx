import { Download, EllipsisVertical, Share, SquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useInstall } from '@/lib/install'

export const INSTALL_TITLE = 'Add Timefulness to your home screen'
export const INSTALL_TEXT = 'Open it like any other app, with one tap and no browser bar.'

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">{n}</span>
      <span className="text-sm">{children}</span>
    </li>
  )
}

const iconClass = 'mx-0.5 inline size-4 align-text-bottom'

/** An install button where the browser allows it, otherwise the steps for iPhone and iPad. */
export function InstallSteps({ onDone }: { onDone?: () => void }) {
  const { canPrompt, promptInstall, installedThisSession } = useInstall()

  if (installedThisSession) return <p className="text-sm font-medium">Installed. Look for Timefulness on your home screen.</p>

  if (canPrompt) {
    return (
      <Button
        onClick={async () => {
          await promptInstall()
          onDone?.()
        }}
      >
        <Download /> Install app
      </Button>
    )
  }
  return (
    <ol className="grid gap-3 rounded-lg border p-4">
      <Step n={1}>
        Tap the <Share className={iconClass} /> <strong>Share</strong> button in Safari
        <span className="text-muted-foreground"> (in the toolbar, or under the <EllipsisVertical className={iconClass} /> menu)</span>
      </Step>
      <Step n={2}>
        Choose <SquarePlus className={iconClass} /> <strong>Add to Home Screen</strong>
      </Step>
      <Step n={3}>
        Tap <strong>Add</strong>
      </Step>
    </ol>
  )
}

/** The install steps in a popup, for the settings menu and the banner. */
export function InstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{INSTALL_TITLE}</DialogTitle>
          <DialogDescription>{INSTALL_TEXT}</DialogDescription>
        </DialogHeader>
        <InstallSteps onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
