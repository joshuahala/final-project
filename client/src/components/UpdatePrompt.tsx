import { useEffect } from 'react'
import { toast } from 'sonner'
import { registerSW } from 'virtual:pwa-register'

// Registers the service worker and offers a reload when a new version has been downloaded.
export function UpdatePrompt() {
  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh() {
        toast('A new version is available', {
          id: 'app-update',
          duration: Infinity,
          action: { label: 'Reload', onClick: () => void updateSW(true) },
        })
      },
    })
  }, [])
  return null
}
