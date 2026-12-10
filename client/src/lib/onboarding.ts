import { useCallback, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createListeners } from '@/lib/listeners'
import { sessionApi, useUser } from '@/lib/session'
import { EMPTY_STATE, isNewAccount, mergeStates, parseState, type OnboardingState } from '@/lib/onboardingLogic'

// Progress is saved on the account (so it follows the person between devices) and also on this
// device (so it works offline and shows up instantly). Either one saying "done" counts.

const LOCAL_PREFIX = 'timefulness-onboarding-'
const localKey = (userId: string) => `${LOCAL_PREFIX}${userId}`

/** Removes the progress saved on this device (it stays on the account). Used when the device is wiped. */
export function forgetOnboardingOnDevice() {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(LOCAL_PREFIX)) localStorage.removeItem(key)
  }
}

function readLocal(userId: string): OnboardingState {
  try {
    return parseState(JSON.parse(localStorage.getItem(localKey(userId)) ?? 'null'))
  } catch {
    return EMPTY_STATE
  }
}

type Loaded = { isNew: boolean; state: OnboardingState }

export function useOnboarding() {
  const user = useUser()
  const queryClient = useQueryClient()
  const userId = user?.id

  const { data } = useQuery<Loaded>({
    queryKey: ['onboarding', userId],
    enabled: Boolean(userId),
    staleTime: Infinity,
    queryFn: async () => {
      const { createdAt, meta } = await sessionApi.getOnboarding()
      return { isNew: isNewAccount(createdAt), state: mergeStates(parseState(meta), readLocal(userId!)) }
    },
  })

  const update = useCallback(
    (patch: Partial<OnboardingState>) => {
      if (!userId) return
      const key = ['onboarding', userId]
      const current = queryClient.getQueryData<Loaded>(key)
      const next = mergeStates(current?.state ?? readLocal(userId), { ...EMPTY_STATE, ...patch })
      localStorage.setItem(localKey(userId), JSON.stringify(next))
      queryClient.setQueryData<Loaded>(key, { isNew: current?.isNew ?? false, state: next })
      // Best effort: the device copy is enough if this can't reach the server right now.
      void sessionApi.saveOnboarding(next).catch(() => {})
    },
    [userId, queryClient],
  )

  return {
    /** False until the saved progress has been read. */
    ready: data !== undefined,
    isNew: data?.isNew ?? false,
    state: data?.state ?? EMPTY_STATE,
    markTourSeen: useCallback(() => update({ tourSeen: true }), [update]),
    dismissChecklist: useCallback(() => update({ checklistDismissed: true }), [update]),
  }
}

// "Take the tour" in the settings menu asks the tour to open again.
const replay = createListeners()
let replayCount = 0

export function replayTour() {
  replayCount++
  replay.emit()
}

/** Changes each time the tour is asked to open again. */
export const useReplayCount = () => useSyncExternalStore(replay.subscribe, () => replayCount)
