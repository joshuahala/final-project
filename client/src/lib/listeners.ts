/** A set of change listeners: `subscribe` for useSyncExternalStore, `emit` to notify them all. */
export function createListeners() {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit() {
      listeners.forEach((l) => l())
    },
  }
}
