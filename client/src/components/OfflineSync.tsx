import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CloudUpload, Loader2, WifiOff } from 'lucide-react'
import { api } from '@/lib/api'
import { fetchAllEvents } from '@/lib/eventStats'
import { countByState, loadOutbox, outbox, useOutbox } from '@/lib/outbox'
import { requestSync, useSyncStatus } from '@/lib/sync'
import { useOnline } from '@/lib/useOnline'

/** Waits until pending changes have been read from this device, so the app never starts without them. */
export function OutboxReady({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    loadOutbox().then(() => !cancelled && setReady(true))
    return () => {
      cancelled = true
    }
  }, [])
  if (!ready) return <p className="p-6 text-sm text-muted-foreground">Loading...</p>
  return <>{children}</>
}

/**
 * Keeps the device and server in step (renders nothing). It syncs when the app opens, when the
 * connection comes back, when you return to the app, and every 30 seconds while changes are
 * waiting. After syncing it saves the full event list and categories for offline use.
 */
export function OfflineSync() {
  const queryClient = useQueryClient()
  const online = useOnline()
  const waiting = useOutbox().some((e) => !e.error)

  useEffect(() => {
    if (!online) return
    requestSync(queryClient).finally(() => {
      void queryClient.prefetchQuery({ queryKey: ['events', 'all'], queryFn: fetchAllEvents, staleTime: 60_000 })
      void queryClient.prefetchQuery({ queryKey: ['categories'], queryFn: api.getCategories, staleTime: 60_000 })
    })
  }, [online, queryClient])

  // Ask the browser not to clear this site's saved data when it is short on space (Safari is
  // otherwise free to drop it, and with it any changes that haven't synced yet).
  useEffect(() => {
    void navigator.storage?.persist?.()
  }, [])

  // Another tab (or the installed app) changed the outbox: sync if it left work, and refresh our
  // data, because it may just have confirmed changes that our copy of the events doesn't have.
  useEffect(
    () =>
      outbox.subscribeRemote(() => {
        void queryClient.invalidateQueries({ queryKey: ['events'] })
        void requestSync(queryClient)
      }),
    [queryClient],
  )

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible') void requestSync(queryClient)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [queryClient])

  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => void requestSync(queryClient), 30_000)
    return () => clearInterval(id)
  }, [waiting, queryClient])

  return null
}

/** Small header status: offline, how many changes are waiting, and anything the server refused. */
export function SyncIndicator() {
  const queryClient = useQueryClient()
  const online = useOnline()
  const { pending, failed } = countByState(useOutbox())
  const status = useSyncStatus()

  if (online && pending === 0 && failed === 0) return null

  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {!online && (
        <span className="flex items-center gap-1">
          <WifiOff className="size-3.5" /> Offline
        </span>
      )}
      {pending > 0 && (
        <button
          type="button"
          disabled={!online || status.syncing}
          onClick={() => void requestSync(queryClient)}
          title={online ? 'Sync now' : 'Will sync when you are back online'}
          className="flex items-center gap-1 rounded px-1 hover:bg-muted disabled:hover:bg-transparent"
        >
          {status.syncing ? <Loader2 className="size-3.5 animate-spin" /> : <CloudUpload className="size-3.5" />}
          {pending} pending
        </button>
      )}
      {failed > 0 && (
        <button
          type="button"
          onClick={() => {
            outbox.retryFailed()
            void requestSync(queryClient)
          }}
          title="The server didn't accept these changes. Open the event to fix or discard it, or retry."
          className="rounded px-1 text-destructive hover:bg-destructive/10"
        >
          {failed} failed · Retry
        </button>
      )}
      {status.needsLogin && <span className="text-destructive">Sign in to sync</span>}
    </div>
  )
}
