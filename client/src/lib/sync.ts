import { useSyncExternalStore } from 'react'
import { onlineManager, type QueryClient } from '@tanstack/react-query'
import { api, ApiError, UnauthorizedError, type TimeEvent } from '@/lib/api'
import { fetchAllEvents } from '@/lib/eventStats'
import { outbox } from '@/lib/outbox'
import { nextEntries, type OutboxEntry } from '@/lib/outboxLogic'

/**
 * Sends the outbox to the server, one entry at a time, when the app is online.
 *
 * What happens to a failed request depends on why it failed:
 *  - no network, or a server error (5xx, 429, 408): stop and try again later; nothing is lost
 *  - 401: the login expired. Stop and show the login form; nothing is lost
 *  - 404 on an update or delete: the event is already gone, so that change is dropped
 *  - 400 or 422: the server rejected the data. The entry is marked failed and skipped, so the
 *    user can fix it or discard it
 *  - anything else (403 from a proxy, 404 on a create, ...): treated as temporary and retried,
 *    so a hiccup never strands someone's data
 *
 * Retries are safe: creates carry a client_id (the server returns the existing event for a
 * repeat), and updates and deletes give the same result when sent twice.
 */

type Status = { syncing: boolean; networkError: boolean; needsLogin: boolean }

let status: Status = { syncing: false, networkError: false, needsLogin: false }
const listeners = new Set<() => void>()

function setStatus(patch: Partial<Status>) {
  const next = { ...status, ...patch }
  if (next.syncing === status.syncing && next.networkError === status.networkError && next.needsLogin === status.needsLogin) return
  status = next
  listeners.forEach((l) => l())
}

export function useSyncStatus(): Status {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => status,
  )
}

async function send(entry: OutboxEntry): Promise<TimeEvent | null> {
  if (entry.kind === 'create') {
    if (entry.cancelled) {
      // Deleted after we tried to create it: remove it by client_id, whether or not it landed.
      await api.deleteEventByClientId(entry.client_id)
      return null
    }
    return api.createEvent(entry.input)
  }
  if (entry.kind === 'update') return api.updateEvent(entry.id, entry.input)
  await api.deleteEvent(entry.id)
  return null
}

/** Refreshes event data from the server. Throws if it can't, so we know not to clear the outbox. */
async function refreshEvents(queryClient: QueryClient) {
  // Day queries nobody is looking at would show stale data (without these changes) when opened
  // again, so drop them. They refetch when needed, or are served from the full list below.
  queryClient.removeQueries({
    queryKey: ['events'],
    type: 'inactive',
    predicate: (q) => q.queryKey[1] !== 'all',
  })
  await Promise.all([
    queryClient.refetchQueries({ queryKey: ['events'], type: 'active' }, { throwOnError: true }),
    queryClient.fetchQuery({ queryKey: ['events', 'all'], queryFn: fetchAllEvents, staleTime: 0 }),
  ])
}

async function run(queryClient: QueryClient) {
  if (outbox.getAll().length === 0 || !onlineManager.isOnline()) return
  setStatus({ syncing: true })
  // If the user signs out while this runs, the outbox is cleared. Anything we learn after that
  // must not be written back into it (or into the cleared cache).
  const epoch = outbox.getEpoch()

  const done: { entry: OutboxEntry; saved: TimeEvent | null }[] = []
  try {
    for (const queued of nextEntries(outbox.getAll())) {
      // Send the current version: it may have been edited since this pass started.
      const entry = outbox.getAll().find((e) => e.key === queued.key)
      if (!entry || entry.error) continue

      if (outbox.getEpoch() !== epoch) break
      try {
        // Saved before sending: if the answer is lost, we still know the server may have it.
        if (entry.kind === 'create' && !entry.cancelled) await outbox.markAttempted(entry.key)
        done.push({ entry, saved: await send(entry) })
        setStatus({ networkError: false, needsLogin: false })
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          setStatus({ needsLogin: true })
          queryClient.invalidateQueries({ queryKey: ['session'] }) // shows the login form
          break
        }
        if (err instanceof ApiError) {
          if (err.status === 404 && entry.kind !== 'create') {
            done.push({ entry, saved: null }) // already gone on the server
            continue
          }
          if (err.status === 400 || err.status === 422) {
            outbox.markFailed(entry.key, entry.rev, err.message)
            continue
          }
        }
        setStatus({ networkError: true })
        break
      }
    }
  } finally {
    if (done.length && outbox.getEpoch() === epoch) {
      try {
        await refreshEvents(queryClient)
        // Only now is it safe to forget them: the app has the server's version to show instead.
        // If the refresh failed they stay queued and are simply sent again later.
        if (outbox.getEpoch() === epoch) for (const { entry, saved } of done) outbox.resolve(entry, saved)
      } catch {
        setStatus({ networkError: true })
      }
    }
    setStatus({ syncing: false })
  }
}

/**
 * Only one tab (or the installed app) syncs at a time. If another one is already syncing we
 * skip: it will tell us when the outbox changes, and our timer tries again anyway.
 */
async function withSyncLock(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return fn()
  await locks.request('timefulness-sync', { ifAvailable: true }, async (lock) => {
    if (lock) await fn()
  })
}

let running: Promise<void> | null = null
let again = false

/** Sync now (or right after the current sync finishes). Never runs two at once. */
export function requestSync(queryClient: QueryClient): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = withSyncLock(() => run(queryClient)).finally(() => {
    running = null
    if (again) {
      again = false
      void requestSync(queryClient)
    }
  })
  return running
}
