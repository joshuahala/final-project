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

// Created on first use, so importing this file never needs the configuration (tests don't).
let client: SupabaseClient | undefined
function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
    client.auth.onAuthStateChange((event, session) => {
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

export const sessionApi = {
  /** The access token to send with requests, renewed first if it has expired. Null if signed out. */
  async getToken(): Promise<string | null> {
    return tokenFrom(await supabase().auth.getSession())
  },
  async signIn(email: string, password: string) {
    const { error } = await supabase().auth.signInWithPassword({ email, password })
    if (error) throw new Error(error.message)
  },
  /** Ends the login on this device. Needs no network. */
  async signOut() {
    await supabase().auth.signOut({ scope: 'local' }).catch(() => {})
    setUser(null)
  },
}
