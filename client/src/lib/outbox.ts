import { useSyncExternalStore } from 'react'
import type { EventInput, TimeEvent } from '@/lib/api'
import {
  discardEntry,
  markAttempted,
  markFailed,
  queueCreate,
  queueDelete,
  queueEdit,
  resolveEntry,
  retryFailed,
  type EventRef,
  type OutboxEntry,
} from '@/lib/outboxLogic'
import { createIdbStorage, type OutboxStorage } from '@/lib/outboxStorage'

/**
 * The outbox: changes made on this device that the server hasn't confirmed yet.
 * State lives in memory (so React can read it synchronously) and is mirrored to storage, so it
 * survives reloads and closing the app. The rules live in outboxLogic.ts.
 *
 * Several tabs (or the installed app plus a browser tab) can be open at once. Each saves only the
 * entries it changed and tells the others, who reload from storage.
 */
export function createOutbox(storage: OutboxStorage) {
  let entries: OutboxEntry[] = []
  /** Bumped by clear(), so work that started before a sign-out can tell it must not touch the outbox. */
  let epoch = 0
  /** Bumped by every local change, so a reload can tell it raced with one. */
  let localVersion = 0
  let loadPromise: Promise<void> | null = null
  let writeChain: Promise<void> = Promise.resolve()
  const listeners = new Set<() => void>()
  const remoteListeners = new Set<() => void>()

  const warn = (what: string) => (e: unknown) => console.warn(what, e)

  function persist(changes: { set: OutboxEntry[]; remove: string[] }) {
    writeChain = writeChain
      .then(() => storage.write(changes))
      .then(() => storage.notifyChange())
      .catch(warn('Could not save pending changes to this device.'))
  }

  /** Apply a new list. Returns whether anything changed. */
  function change(next: OutboxEntry[]): boolean {
    if (next === entries) return false
    const previous = new Map(entries.map((e) => [e.key, e]))
    const nextKeys = new Set(next.map((e) => e.key))
    const set = next.filter((e) => previous.get(e.key) !== e)
    const remove = entries.filter((e) => !nextKeys.has(e.key)).map((e) => e.key)
    entries = next
    localVersion++
    if (set.length || remove.length) persist({ set, remove })
    listeners.forEach((l) => l())
    return true
  }

  /** Reads the saved outbox. Safe to call more than once; a failed read can be retried. */
  function load(): Promise<void> {
    loadPromise ??= storage
      .loadAll()
      .then((saved) => {
        const inMemory = new Set(entries.map((e) => e.key))
        entries = [...saved.filter((s) => !inMemory.has(s.key)), ...entries]
        listeners.forEach((l) => l())
      })
      .catch((e) => {
        loadPromise = null
        console.warn('Could not read pending changes from this device.', e)
      })
    return loadPromise
  }

  /** Another tab changed the saved outbox: take its version. */
  async function reloadFromStorage() {
    try {
      for (;;) {
        const version = localVersion
        await writeChain // our own writes must land first, or we would read around them
        const saved = await storage.loadAll()
        if (version === localVersion) {
          entries = saved
          listeners.forEach((l) => l())
          remoteListeners.forEach((l) => l())
          return
        }
        // Something changed here while reading; read again so it isn't overwritten.
      }
    } catch (e) {
      console.warn('Could not read pending changes from this device.', e)
    }
  }

  storage.onRemoteChange(() => void reloadFromStorage())

  return {
    load,
    getAll: () => entries,
    getEpoch: () => epoch,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Called when another tab changed the outbox (e.g. to sync, or to refresh data it confirmed). */
    subscribeRemote(listener: () => void) {
      remoteListeners.add(listener)
      return () => {
        remoteListeners.delete(listener)
      }
    },

    /** Queue a new event. Returns the id used to track it. */
    create(input: EventInput): string {
      const client_id = crypto.randomUUID()
      change(queueCreate(entries, input, client_id))
      return client_id
    },
    /** Returns false if the event is no longer in the outbox to be edited (it changed under you). */
    edit(ref: EventRef, input: EventInput, source: TimeEvent['source']): boolean {
      return change(queueEdit(entries, ref, input, source))
    },
    /** Returns false if there was nothing to delete (the event changed under you). */
    remove(ref: EventRef): boolean {
      return change(queueDelete(entries, ref))
    },
    /** Throw away a pending change (e.g. one the server refused). */
    discard(key: string) {
      change(discardEntry(entries, key))
    },
    retryFailed() {
      change(retryFailed(entries))
    },

    // Used by the sync loop.
    /** Saved before a create is first sent, so a crash mid-send still knows it may have landed. */
    async markAttempted(key: string) {
      if (change(markAttempted(entries, key))) await writeChain
    },
    markFailed(key: string, rev: number, error: string) {
      change(markFailed(entries, key, rev, error))
    },
    resolve(sent: OutboxEntry, saved: Pick<TimeEvent, 'id' | 'source'> | null) {
      change(resolveEntry(entries, sent, saved))
    },

    /** Forget everything (used on sign-out). */
    async clear() {
      epoch++
      change([])
      await writeChain
    },
  }
}

export type Outbox = ReturnType<typeof createOutbox>

export const outbox: Outbox = createOutbox(createIdbStorage())

/** Waits until pending changes have been read from this device. */
export const loadOutbox = () => outbox.load()

/** The pending changes, re-rendering when they change. */
export function useOutbox(): OutboxEntry[] {
  return useSyncExternalStore(outbox.subscribe, outbox.getAll)
}

export function countByState(list: OutboxEntry[]) {
  const failed = list.filter((e) => e.error).length
  return { pending: list.length - failed, failed, total: list.length }
}
