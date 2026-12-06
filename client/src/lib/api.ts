export type Category = {
  id: number
  description: string
  color: string // palette name, see lib/categories.ts
}

export type CategoryInput = {
  description: string
  color: string
}

export type TimeEvent = {
  id: number
  description: string
  start_time: string // ISO timestamp
  end_time: string
  duration: number // minutes
  category_id: number
  source: 'manual' | 'ai'
  client_id: string | null // set by the client on create; null for older events
}

/** One suggested event from the AI. Times are the user's local date and HH:mm. */
export type EventProposal = {
  description: string
  date: string // yyyy-MM-dd
  start: string // HH:mm
  end: string // HH:mm
  category_id: number
}

/** Answer to an "Ask" question, plus the SQL the AI ran to get it. */
export type AskResponse = {
  answer: string
  queries: { sql: string; rows?: number; error?: string }[]
}

export type EventInput = {
  description: string
  start_time: string // ISO string with offset (toISOString() is fine)
  end_time: string
  category_id: number
  client_id?: string // UUID chosen when creating, makes a retried create safe
}

// Requests go to /api, which the Vite dev server proxies to the Express server.
const BASE = '/api'
const TOKEN_KEY = 'time-tracker-token'

export const auth = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

/** Thrown when the server says we're not signed in (HTTP 401). */
export class UnauthorizedError extends Error {}

/** Thrown when the server answered with an error. A failed fetch (no network) is not an ApiError. */
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = auth.getToken()
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  })
  // The server slides the login forward while the app is in use.
  const refreshed = res.headers.get('X-Refresh-Token')
  if (refreshed && res.ok) auth.setToken(refreshed)
  if (res.status === 401 && path !== '/login') {
    auth.clear()
    throw new UnauthorizedError('Please sign in')
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body?.error === 'string') message = body.error
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(message, res.status)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export const api = {
  getSession: () => request<{ ok: true; authRequired: boolean }>('/session'),
  login: (password: string) =>
    request<{ token: string }>('/login', { method: 'POST', body: JSON.stringify({ password }) }),
  getCategories: () => request<Category[]>('/categories'),
  createCategory: (input: CategoryInput) =>
    request<Category>('/categories', { method: 'POST', body: JSON.stringify(input) }),
  updateCategory: (id: number, input: CategoryInput) =>
    request<Category>(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteCategory: (id: number) => request<void>(`/categories/${id}`, { method: 'DELETE' }),
  getEvents: (from: string, to: string) =>
    request<TimeEvent[]>(
      `/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  createEvent: (input: EventInput) =>
    request<TimeEvent>('/events', { method: 'POST', body: JSON.stringify(input) }),
  updateEvent: (id: number, input: EventInput) =>
    request<TimeEvent>(`/events/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  parseDayText: (input: { text: string; today: string; time: string; timezone: string }) =>
    request<{ events: EventProposal[]; notes: string }>('/ai/parse', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  createAiEvents: (events: EventInput[]) =>
    request<TimeEvent[]>('/ai/events', { method: 'POST', body: JSON.stringify({ events }) }),
  askQuestion: (input: { question: string; today: string; timezone: string }) =>
    request<AskResponse>('/ai/ask', { method: 'POST', body: JSON.stringify(input) }),
  deleteEvent: (id: number) => request<void>(`/events/${id}`, { method: 'DELETE' }),
  /** Removes the event created with this client_id, if there is one. Succeeds either way. */
  deleteEventByClientId: (clientId: string) =>
    request<void>(`/events/by-client/${clientId}`, { method: 'DELETE' }),
}
