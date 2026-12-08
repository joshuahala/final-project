import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useIsRestoring, useQueryClient } from '@tanstack/react-query'
import { claimDevice } from '@/lib/deviceOwner'
import { useUser } from '@/lib/session'
import { wipeDevice } from '@/lib/wipeDevice'

/**
 * Sits inside the login gate. Before the app shows anything, makes sure the data saved on this
 * device belongs to the person who is signed in, and clears it if it belongs to someone else.
 */
export function DeviceGate({ children }: { children: ReactNode }) {
  const user = useUser()
  const queryClient = useQueryClient()
  const restoring = useIsRestoring() // the saved cache loads asynchronously; clearing must come after
  const [claimedBy, setClaimedBy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const shownFor = useRef<string | null>(null)

  useEffect(() => {
    if (restoring || !user) return
    let cancelled = false
    // The person changed while the app was open (the login was replaced from another tab):
    // what is in memory belongs to the previous person.
    if (shownFor.current && shownFor.current !== user.id) queryClient.removeQueries()
    claimDevice(user.id, () => wipeDevice(queryClient)).then(
      () => {
        if (cancelled) return
        shownFor.current = user.id
        setClaimedBy(user.id)
      },
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [restoring, user, queryClient])

  if (failed) {
    return <p className="p-6 text-sm text-destructive">Couldn't clear the previous person's data from this device. Reload the page to try again.</p>
  }
  if (!user || claimedBy !== user.id) return <p className="p-6 text-sm text-muted-foreground">Loading...</p>
  return <>{children}</>
}
