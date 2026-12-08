/**
 * Whose data is on this device. The saved events, categories and unsynced changes belong to one
 * person. If someone else signs in here (the login expired and a different person used the form,
 * or the session was replaced from another tab), their data must never mix with the previous
 * person's: they would see it, and the previous person's waiting changes would be sent to the
 * wrong account.
 */
const OWNER_KEY = 'timefulness-device-owner'

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * Record `userId` as the owner of this device's data. If it belonged to a different person,
 * `wipe` runs first. A device with no recorded owner (an install from before this existed, or
 * one that was logged out) is simply claimed: there is nothing to protect.
 */
export async function claimDevice(userId: string, wipe: () => Promise<void>, store: KeyValue = localStorage) {
  const owner = store.getItem(OWNER_KEY)
  if (owner && owner !== userId) await wipe()
  store.setItem(OWNER_KEY, userId)
}

/** Forget the owner (used on log out, after the data has been wiped). */
export function releaseDevice(store: KeyValue = localStorage) {
  store.removeItem(OWNER_KEY)
}
