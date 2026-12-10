import type { QueryClient } from '@tanstack/react-query'
import { releaseDevice } from '@/lib/deviceOwner'
import { forgetOnboardingOnDevice } from '@/lib/onboarding'
import { outbox } from '@/lib/outbox'
import { persister } from '@/lib/persist'
import { unsubscribeThisDevice } from '@/lib/push'
import { sessionApi } from '@/lib/session'

/** Removes everything this app saved on the device: unsynced changes, events and categories. */
export async function wipeDevice(queryClient: QueryClient) {
  await outbox.clear()
  queryClient.removeQueries()
  await persister.removeClient()
  forgetOnboardingOnDevice()
}

/** Ends the login on this device and leaves nothing of this person's behind. */
export async function signOutAndWipe(queryClient: QueryClient) {
  // Stop reminders on this device first, while the login still works, so the next person to use
  // it doesn't get this person's reminders.
  // Never let this hold up signing out: give it a few seconds, then carry on.
  await Promise.race([unsubscribeThisDevice().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))])
  // Sign out first: that removes the app from the screen, so nothing refetches and saves data
  // again while we clear the device below.
  await sessionApi.signOut()
  await wipeDevice(queryClient)
  releaseDevice()
}
