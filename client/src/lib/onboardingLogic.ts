// The rules for who sees the welcome tour and the getting-started checklist. Kept free of React
// and the network so they can be tested.

/**
 * Accounts created before this moment are existing users: they never see the tour or checklist
 * on their own (they can still replay the tour from the settings menu).
 */
export const ONBOARDING_START = '2026-12-10T20:00:00Z'

export type OnboardingState = { tourSeen: boolean; checklistDismissed: boolean }

export const EMPTY_STATE: OnboardingState = { tourSeen: false, checklistDismissed: false }

export function isNewAccount(createdAt: string | undefined): boolean {
  if (!createdAt) return false
  const created = Date.parse(createdAt)
  return Number.isFinite(created) && created >= Date.parse(ONBOARDING_START)
}

/** Reads saved progress, ignoring anything that isn't the shape we wrote. */
export function parseState(raw: unknown): OnboardingState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { tourSeen: o.tourSeen === true, checklistDismissed: o.checklistDismissed === true }
}

/** Progress counts as made if either source says so: it only ever moves forward. */
export function mergeStates(a: OnboardingState, b: OnboardingState): OnboardingState {
  return {
    tourSeen: a.tourSeen || b.tourSeen,
    checklistDismissed: a.checklistDismissed || b.checklistDismissed,
  }
}

export type ChecklistInput = {
  eventCount: number
  aiEventCount: number
  goalCount: number
  remindersOn: boolean
}

export type ChecklistId = 'event' | 'ai' | 'goal' | 'reminder'

export function checklistItems(input: ChecklistInput): { id: ChecklistId; label: string; done: boolean }[] {
  return [
    { id: 'event', label: 'Log your first event', done: input.eventCount > 0 },
    { id: 'ai', label: 'Try Log with AI', done: input.aiEventCount > 0 },
    { id: 'goal', label: 'Set a goal', done: input.goalCount > 0 },
    { id: 'reminder', label: 'Turn on a reminder', done: input.remindersOn },
  ]
}
