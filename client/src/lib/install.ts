import { useCallback, useSyncExternalStore } from 'react'
import { createListeners } from '@/lib/listeners'
import { isBannerDue, isIosDevice, isMobileDevice, parseNag, type InstallNag } from '@/lib/installLogic'

// Installing is per device, so what we remember here lives on this device, not the account.

const NAG_KEY = 'timefulness-install-nag'

/** Chrome's install prompt, saved until the person asks for it. Not in the TS DOM types. */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const changes = createListeners()
let deferred: InstallPromptEvent | null = null
let installed = false
let installedThisSession = false // installed just now, as opposed to already running as an app
let nag: InstallNag = readNag()
let version = 0 // bumped on any change so useSyncExternalStore sees a new snapshot

function readNag(): InstallNag {
  try {
    return parseNag(JSON.parse(localStorage.getItem(NAG_KEY) ?? 'null'))
  } catch {
    return parseNag(null)
  }
}

function changed() {
  version++
  changes.emit()
}

/** True when running from the home screen / as an installed app already. */
function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

installed = isStandalone()

// Registered at import time: the browser fires this early and only once.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e as InstallPromptEvent
  changed()
})
window.addEventListener('appinstalled', () => {
  deferred = null
  installed = true
  installedThisSession = true
  changed()
})

const ios = isIosDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)
const mobile = isMobileDevice(navigator.userAgent, ios, window.matchMedia('(hover: none) and (pointer: coarse)').matches)

export function useInstall() {
  useSyncExternalStore(changes.subscribe, () => version)

  const promptInstall = useCallback(async () => {
    if (!deferred) return
    const event = deferred
    deferred = null
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') {
      installed = true
      installedThisSession = true
    }
    changed()
  }, [])

  const dismissBanner = useCallback(() => {
    nag = { dismissals: nag.dismissals + 1, lastDismissedAt: Date.now() }
    try {
      localStorage.setItem(NAG_KEY, JSON.stringify(nag))
    } catch {
      // Storage can be unavailable (private mode); it just means we may ask again sooner.
    }
    changed()
  }, [])

  // Browsers that can't install the app (desktop Safari, Firefox) get no prompt at all.
  const canPrompt = deferred !== null
  const needsManualSteps = ios && !installed
  return {
    installed,
    installedThisSession,
    canPrompt,
    needsManualSteps,
    /** Worth showing install UI: one tap is possible, or iOS steps are needed. */
    available: !installed && (canPrompt || needsManualSteps),
    /** The banner is due: on a phone or tablet, not installed, and not recently dismissed. */
    bannerDue: mobile && !installed && (canPrompt || needsManualSteps) && isBannerDue(nag, Date.now()),
    promptInstall,
    dismissBanner,
  }
}
