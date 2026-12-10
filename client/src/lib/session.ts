import { useSyncExternalStore } from 'react'
import { createClient, isAuthRetryableFetchError, type AuthError, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { createListeners } from '@/lib/listeners'

/**
 * Who is signed in. Supabase Auth keeps the login (and renews its short-lived access token while
 * the app is online). We also remember the user on the device, so the app still opens offline
 * after the access token has expired: it only goes back to the login form on an explicit sign
 * out, or when the server says the login is no longer valid.
 */
export type User = { id: string; email: string }

const USER_KEY = 'timefulness-user'

function readUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
  } catch {
    return null
  }
}

let user = readUser()
const listeners = createListeners()

function setUser(next: User | null) {
  user = next
  if (next) localStorage.setItem(USER_KEY, JSON.stringify(next))
  else localStorage.removeItem(USER_KEY)
  listeners.emit()
}

export const useUser = () => useSyncExternalStore(listeners.subscribe, () => user)

// True from opening a password reset link until a new password is saved. The link signs the
// person in, but they must choose a new password before using the app.
let recovering = false
function setRecovering(next: boolean) {
  recovering = next
  listeners.emit()
}
export const useRecovering = () => useSyncExternalStore(listeners.subscribe, () => recovering)

// Created on first use, so importing this file never needs the configuration (tests don't).
let client: SupabaseClient | undefined
function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (session) {
        if (session.user.id !== user?.id) setUser({ id: session.user.id, email: session.user.email ?? '' })
      } else if (event === 'SIGNED_OUT') {
        setUser(null)
      }
    })
  }
  return client
}

/** Call once at startup, so the saved login is picked up and kept fresh. */
export function startSession() {
  supabase()
}

/**
 * The access token from a session lookup, or null if there is no session. If the token had
 * expired and could not be renewed because we are offline (or Supabase is down), this throws a
 * network error like a failed request would, instead of returning null: null means "signed out",
 * and sending the request without a token would sign the person out for no reason.
 */
export function tokenFrom(result: { data: { session: Session | null }; error: AuthError | null }): string | null {
  const { data, error } = result
  if (data.session) return data.session.access_token
  if (error && isAuthRetryableFetchError(error)) throw new TypeError('Could not reach the sign-in service')
  return null
}

/** Signing in failed because the link in the confirmation email hasn't been clicked yet. */
export class EmailNotConfirmedError extends Error {
  constructor() {
    super("Your email isn't confirmed yet. Open the confirmation link we emailed you (check spam too), then sign in.")
  }
}

export const sessionApi = {
  /** The access token to send with requests, renewed first if it has expired. Null if signed out. */
  async getToken(): Promise<string | null> {
    return tokenFrom(await supabase().auth.getSession())
  },
  async signIn(email: string, password: string) {
    const { error } = await supabase().auth.signInWithPassword({ email, password })
    if (error?.code === 'email_not_confirmed') throw new EmailNotConfirmedError()
    if (error) throw new Error(error.message)
  },
  /** Creates an account. Resolves to 'confirm-email' if they must click a link before signing in. */
  async signUp(email: string, password: string): Promise<'signed-in' | 'confirm-email'> {
    const { data, error } = await supabase().auth.signUp({ email, password })
    if (error) throw new Error(error.message)
    return data.session ? 'signed-in' : 'confirm-email'
  },
  /** Sends the confirmation email again. */
  async resendConfirmation(email: string) {
    const { error } = await supabase().auth.resend({ type: 'signup', email })
    if (error) throw new Error(error.message)
  },
  /** Emails a link that lets the person choose a new password. */
  async sendPasswordReset(email: string) {
    const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error) throw new Error(error.message)
  },
  /** Saves the new password chosen after following a reset link. */
  async setNewPassword(password: string) {
    const { error } = await supabase().auth.updateUser({ password })
    if (error) throw new Error(error.message)
    setRecovering(false)
  },
  /** When the account was created and what onboarding progress is saved on it. Read from the saved login, no network. */
  async getOnboarding(): Promise<{ createdAt: string | undefined; meta: unknown }> {
    const { session } = (await supabase().auth.getSession()).data
    return { createdAt: session?.user.created_at, meta: session?.user.user_metadata?.onboarding }
  },
  /** Saves onboarding progress on the account, so it follows the person to other devices. */
  async saveOnboarding(meta: { tourSeen: boolean; checklistDismissed: boolean }) {
    const { error } = await supabase().auth.updateUser({ data: { onboarding: meta } })
    if (error) throw new Error(error.message)
  },
  /** Ends the login on this device. Needs no network. */
  async signOut() {
    await supabase().auth.signOut({ scope: 'local' }).catch(() => {})
    setRecovering(false)
    setUser(null)
  },
}
