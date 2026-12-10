import { api } from '@/lib/api'

// Evening reminders use web push: the browser subscribes with the server's public key, the server
// stores the subscription, and the service worker (sw/sw.ts) shows the notification.

/** Can this browser receive push at all? (On iPhone this is only true once the app is on the Home Screen.) */
export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** iPhone/iPad in a normal browser tab: push only works after "Add to Home Screen". */
export function needsInstallForPush(): boolean {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  return ios && !standalone
}

function toUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  // Not `.ready`: that never resolves when no service worker is registered (e.g. the dev server),
  // which would make anything waiting on this hang, including signing out.
  const registration = await navigator.serviceWorker.getRegistration()
  return registration ? registration.pushManager.getSubscription() : null
}

/** Whether this device is subscribed right now. */
export async function isSubscribed(): Promise<boolean> {
  return (await currentSubscription()) !== null
}

/** Asks permission (must be called from a tap), subscribes this device, and tells the server. */
export async function subscribeThisDevice(): Promise<void> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings, then try again.')
  const { key } = await api.getPushKey()
  const registration = await navigator.serviceWorker.ready
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toUint8Array(key) }))
  await api.savePushSubscription(subscription.toJSON())
}

/** Stops reminders on this device. The browser side always happens, even if the server can't be reached. */
export async function unsubscribeThisDevice(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  const endpoint = subscription.endpoint
  await subscription.unsubscribe()
  try {
    await api.deletePushSubscription(endpoint)
  } catch {
    // Offline or signed out: the server drops the dead endpoint the next time it tries to send to it.
  }
}
