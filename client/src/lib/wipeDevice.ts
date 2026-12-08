import type { QueryClient } from '@tanstack/react-query'
import { outbox } from '@/lib/outbox'
import { persister } from '@/lib/persist'

/** Removes everything this app saved on the device: unsynced changes, events and categories. */
export async function wipeDevice(queryClient: QueryClient) {
  // The outbox can only forget entries it has read, so read the saved ones first.
  await outbox.load()
  await outbox.clear()
  queryClient.removeQueries()
  await persister.removeClient()
}
