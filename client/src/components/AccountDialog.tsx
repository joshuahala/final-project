import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { useOnline } from '@/lib/useOnline'
import { signOutAndWipe } from '@/lib/wipeDevice'

type Props = { open: boolean; onOpenChange: (open: boolean) => void }

export function AccountDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Your account</DialogTitle>
          <DialogDescription>Download your data, or delete your account.</DialogDescription>
        </DialogHeader>
        {open && <AccountActions />}
      </DialogContent>
    </Dialog>
  )
}

function AccountActions() {
  const queryClient = useQueryClient()
  const online = useOnline()
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null)
  const [confirmText, setConfirmText] = useState('')

  async function download() {
    setBusy('export')
    try {
      const data = await api.exportAccount()
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'timefulness-export.json'
      link.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't download your data")
    } finally {
      setBusy(null)
    }
  }

  async function deleteAccount() {
    setBusy('delete')
    try {
      await api.deleteAccount()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete the account")
      setBusy(null)
      return
    }
    await signOutAndWipe(queryClient)
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button variant="outline" disabled={!online || busy !== null} onClick={download}>
          <Download /> {busy === 'export' ? 'Preparing...' : 'Download my data'}
        </Button>
        <p className="text-xs text-muted-foreground">A JSON file with all your categories and events.</p>
      </div>
      <div className="grid gap-2 border-t pt-4">
        <p className="text-sm font-medium">Delete account</p>
        <p className="text-xs text-muted-foreground">
          This permanently deletes your account, events and categories. It can't be undone. Type <b>delete</b> to confirm.
        </p>
        <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} aria-label="Type delete to confirm" />
        <Button
          variant="destructive"
          disabled={!online || busy !== null || confirmText.trim().toLowerCase() !== 'delete'}
          onClick={deleteAccount}
        >
          {busy === 'delete' ? 'Deleting...' : 'Delete my account'}
        </Button>
        {!online && <p className="text-xs text-muted-foreground">You need to be online.</p>}
      </div>
    </div>
  )
}
