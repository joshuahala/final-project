const DAY = 24 * 60 * 60 * 1000

/** How long to wait before asking again after a dismissal. */
export const REMIND_AFTER_MS = 7 * DAY
/** After this many dismissals we stop asking (it's still in the settings menu). */
export const MAX_DISMISSALS = 4

export type InstallNag = { dismissals: number; lastDismissedAt: number }
export const NO_NAG: InstallNag = { dismissals: 0, lastDismissedAt: 0 }

export function parseNag(raw: unknown): InstallNag {
  if (!raw || typeof raw !== 'object') return NO_NAG
  const { dismissals, lastDismissedAt } = raw as Record<string, unknown>
  return {
    dismissals: typeof dismissals === 'number' ? dismissals : 0,
    lastDismissedAt: typeof lastDismissedAt === 'number' ? lastDismissedAt : 0,
  }
}

/** Whether the "add to home screen" banner is due: never dismissed, or dismissed long enough ago. */
export function isBannerDue(nag: InstallNag, now: number): boolean {
  if (nag.dismissals >= MAX_DISMISSALS) return false
  return nag.dismissals === 0 || now - nag.lastDismissedAt >= REMIND_AFTER_MS
}

/** iPhone, iPad (including iPads that pretend to be Macs), and iPod. */
export function isIosDevice(userAgent: string, platform: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1)
}

/** A phone or tablet, as opposed to a computer: iOS, Android, or a touch-only primary pointer. */
export function isMobileDevice(userAgent: string, ios: boolean, coarsePointer: boolean): boolean {
  return ios || /Android/i.test(userAgent) || coarsePointer
}
