import { useSyncExternalStore } from 'react'
import { del, get, set } from 'idb-keyval'
import type { EventInput, TimeEvent } from '@/lib/api'
import {
  discardEntry,
  markFailed,
  queueCreate,
  queueDelete,
  queueEdit,
  resolveEntry,
  retryFailed,
  type EventRef,
  type OutboxEntry,
} from '@/lib/outboxLogic'

/**
 * The persisted outbox: changes made on this device that the server hasn't confirmed yet.
 * State lives in memory (so React can read it synchronously) and is mirrored to IndexedDB,
 * so it survives reloads and closing the app. The rules live in outboxLogic.ts.
 */

const STORAGE_KEY = 'timefulness-outbox'

let entries: OutboxEntry[] = []
let loadPromise: Promise<void> | null = null
let writeChain: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()

function persist() {
  const snapshot = entries
  writeChain = writeChain
    .then(() => (snapshot.length ? set(STORAGE_KEY, snapshot) : del(STORAGE_KEY)))
    .catch((e) => console.warn('Could not save pending changes to this device.', e))
}

function change(next: OutboxEntry[]) {
  if (next === entries) return
  entries = next
  persist()
  listeners.forEach((l) => l())
}

/** Reads the saved outbox from IndexedDB. Safe to call more than once. */
export function loadOutbox(): Promise<void> {
  loadPromise ??= get<OutboxEntry[]>(STORAGE_KEY)
    .then((saved) => {
      if (saved?.length) change([...saved, ...entries.filter((e) => !saved.some((s) => s.key === e.key))])
    })
    .catch((e) => console.warn('Could not read pending changes from this device.', e))
  return loadPromise
}

export const outbox = {
  getAll: () => entries,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /** Queue a new event. Returns the id used to track it. */
  create(input: EventInput): string {
    const client_id = crypto.randomUUID()
    change(queueCreate(entries, input, client_id))
    return client_id
  },
  edit(ref: EventRef, input: EventInput, source: TimeEvent['source']) {
    change(queueEdit(entries, ref, input, source))
  },
  remove(ref: EventRef) {
    change(queueDelete(entries, ref))
  },
  /** Throw away a pending change (e.g. one the server refused). */
  discard(key: string) {
    change(discardEntry(entries, key))
  },
  retryFailed() {
    change(retryFailed(entries))
  },

  // Used by the sync loop.
  markFailed(key: string, rev: number, error: string) {
    change(markFailed(entries, key, rev, error))
  },
  resolve(sent: OutboxEntry, saved: Pick<TimeEvent, 'id' | 'source'> | null) {
    change(resolveEntry(entries, sent, saved))
  },

  /** Forget everything (used on sign-out). */
  async clear() {
    change([])
    await writeChain
  },
}

/** The pending changes, re-rendering when they change. */
export function useOutbox(): OutboxEntry[] {
  return useSyncExternalStore(outbox.subscribe, outbox.getAll)
}

export function countByState(list: OutboxEntry[]) {
  const failed = list.filter((e) => e.error).length
  return { pending: list.length - failed, failed, total: list.length }
}
