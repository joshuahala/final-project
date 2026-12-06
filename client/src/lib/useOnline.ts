import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'

/** Whether the device has a connection, re-rendering when that changes. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  )
}

/**
 * TanStack Query assumes it is online until it hears an "offline" event, which never comes if
 * the app is opened while already offline. Start from what the browser says instead, so an
 * offline start behaves like going offline later.
 */
export function syncOnlineState() {
  if (typeof navigator !== 'undefined') onlineManager.setOnline(navigator.onLine)
}
