import { clear, createStore, delMany, entries as allEntries, setMany, type UseStore } from 'idb-keyval'
import type { OutboxEntry } from '@/lib/outboxLogic'

/**
 * Where the outbox is saved. Each entry is stored under its own key (not as one array), so two
 * tabs changing different events can't overwrite each other, and a failed read can't wipe the
 * entries that were saved.
 */
export type OutboxStorage = {
  loadAll(): Promise<OutboxEntry[]>
  write(changes: { set: OutboxEntry[]; remove: string[] }): Promise<void>
  /** Deletes every saved entry, including ones this tab never read. */
  clearAll(): Promise<void>
  /** Tell other tabs that the saved outbox changed. */
  notifyChange(): void
  /** Called when another tab changed the saved outbox. */
  onRemoteChange(listener: () => void): void
}

/** IndexedDB, with a BroadcastChannel to keep other tabs and the installed app in step. */
export function createIdbStorage(): OutboxStorage {
  // Created on first use, so importing this file never touches IndexedDB.
  let store: UseStore | undefined
  const getStore = () => (store ??= createStore('timefulness-outbox', 'entries'))
  let channel: BroadcastChannel | undefined
  const getChannel = () =>
    (channel ??=
      typeof window === 'undefined' || typeof BroadcastChannel === 'undefined'
        ? undefined
        : new BroadcastChannel('timefulness-outbox'))

  return {
    async loadAll() {
      return (await allEntries<string, OutboxEntry>(getStore())).map(([, entry]) => entry)
    },
    async write({ set, remove }) {
      const db = getStore()
      await Promise.all([
        setMany(set.map((e) => [e.key, e] as [string, OutboxEntry]), db),
        delMany(remove, db),
      ])
    },
    clearAll: () => clear(getStore()),
    notifyChange() {
      getChannel()?.postMessage('changed')
    },
    onRemoteChange(listener) {
      getChannel()?.addEventListener('message', () => listener())
    },
  }
}
