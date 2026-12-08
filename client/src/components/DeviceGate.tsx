import { useEffect, useState, type ReactNode } from 'react'
import { useIsRestoring, useQueryClient } from '@tanstack/react-query'
import { claimDevice } from '@/lib/deviceOwner'
import { useUser } from '@/lib/session'
import { wipeDevice } from '@/lib/wipeDevice'

/**
 * Whose data this tab holds in memory. Outside React state on purpose: the gate unmounts when
 * the person is signed out (even from another tab), and this must outlive that.
 */
let memoryOwner: string | null = null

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

  useEffect(() => {
    if (restoring || !user) return
    let cancelled = false
    // A different person than the one whose data this tab holds (the login was replaced or
    // signed out elsewhere): what is in memory is not theirs.
    if (memoryOwner && memoryOwner !== user.id) queryClient.removeQueries()
    claimDevice(user.id, () => wipeDevice(queryClient)).then(
      () => {
        if (cancelled) return
        memoryOwner = user.id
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
