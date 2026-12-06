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
 *  - any other 4xx: the server rejected the data. The entry is marked failed and skipped, so
 *    the user can fix it or discard it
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
  if (entry.kind === 'create') return api.createEvent(entry.input)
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

  const done: { entry: OutboxEntry; saved: TimeEvent | null }[] = []
  try {
    for (const queued of nextEntries(outbox.getAll())) {
      // Send the current version: it may have been edited since this pass started.
      const entry = outbox.getAll().find((e) => e.key === queued.key)
      if (!entry || entry.error) continue

      try {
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
          const retryLater = err.status >= 500 || err.status === 429 || err.status === 408
          if (!retryLater) {
            outbox.markFailed(entry.key, entry.rev, err.message)
            continue
          }
        }
        setStatus({ networkError: true })
        break
      }
    }
  } finally {
    if (done.length) {
      try {
        await refreshEvents(queryClient)
        // Only now is it safe to forget them: the app has the server's version to show instead.
        // If the refresh failed they stay queued and are simply sent again later.
        for (const { entry, saved } of done) outbox.resolve(entry, saved)
      } catch {
        setStatus({ networkError: true })
      }
    }
    setStatus({ syncing: false })
  }
}

let running: Promise<void> | null = null
let again = false

/** Sync now (or right after the current sync finishes). Never runs two at once. */
export function requestSync(queryClient: QueryClient): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = run(queryClient).finally(() => {
    running = null
    if (again) {
      again = false
      void requestSync(queryClient)
    }
  })
  return running
}
