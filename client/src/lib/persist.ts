import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { del, get, set } from 'idb-keyval'

/** How long saved data is kept on this device (also used as the in-memory cache lifetime). */
export const CACHE_MAX_AGE = 30 * 24 * 60 * 60 * 1000

/** Saves the query cache (events and categories) to IndexedDB so it's there offline. */
export const persister = createAsyncStoragePersister({
  storage: {
    getItem: async (key) => (await get<string>(key)) ?? null,
    setItem: (key, value) => set(key, value),
    removeItem: (key) => del(key),
  },
  key: 'timefulness-query-cache',
  throttleTime: 1000,
})

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister,
  maxAge: CACHE_MAX_AGE,
  // Bump this to throw away everyone's saved data after a change to its shape.
  buster: 'v1',
  dehydrateOptions: {
    // Only what offline needs: the goals, the day's mood, the full event list (every day is served from it) and the
    // categories. Not the per-day queries (they would just duplicate it), the login check, or
    // AI answers.
    shouldDehydrateQuery: (query) => {
      if (query.state.status !== 'success') return false
      const [kind, scope] = query.queryKey
      return kind === 'categories' || kind === 'goals' || kind === 'mood' || (kind === 'events' && scope === 'all')
    },
  },
}
