import { sessionApi } from '@/lib/session'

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

/** A goal on one category: "at least" or "at most" an amount of time per day or week. */
export type Goal = {
  id: number
  category_id: number
  kind: 'at_least' | 'at_most'
  period: 'day' | 'week'
  minutes: number
  days: number[] // weekdays it applies to: 0 = Sunday ... 6 = Saturday
  start_date: string // yyyy-MM-dd, local. Earlier days don't count.
}

export type ShareEntry = { id: number; email: string; status: 'pending' | 'accepted' }
export type SharesList = { outgoing: ShareEntry[]; incoming: ShareEntry[] }

/** How one of a friend's goals is going. The amount, kind and days of the goal are never sent. */
export type FriendGoal = {
  category_id: number
  scope: 'today' | 'week' // today: a daily goal in the week in progress. week: a whole week.
  progress: number // 0 to 1
  met: boolean
}

/** What a friend shares: minutes per category per day (no event names), their categories, and goal progress. */
export type ShareWeek = {
  email: string
  minutes: { category_id: number; day: string; minutes: number }[]
  categories: Category[]
  goals: FriendGoal[]
}

export type GoalInput = Pick<Goal, 'kind' | 'period' | 'minutes' | 'days'>

/** Evening reminder settings. `hour` is the local hour of day (0-23). */
export type ReminderSetting = {
  enabled: boolean
  hour: number
  time_zone: string // IANA name, e.g. America/Denver
  skip_if_logged: boolean // true: no reminder if they already logged an event today
  morning_enabled: boolean // morning "have a good day" message
  morning_hour: number
  weekly_enabled: boolean // Sunday "your week in review" notification
  weekly_hour: number
}

/** How the day felt, 1 (rough) to 5 (great). `day` is the person's local date, yyyy-MM-dd. */
export type DayMood = { day: string; mood: number }

export type EventInput = {
  description: string
  start_time: string // ISO string with offset (toISOString() is fine)
  end_time: string
  category_id: number
  client_id?: string // UUID chosen when creating, makes a retried create safe
}

// Requests go to /api, which the Vite dev server proxies to the Express server.
const BASE = '/api'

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
  const token = await sessionApi.getToken()
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  })
  if (res.status === 401) {
    await sessionApi.signOut() // shows the login form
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
  /** A short written summary of a week, from plain facts about it. */
  weeklySummary: (facts: string[]) =>
    request<{ summary: string }>('/ai/weekly-summary', { method: 'POST', body: JSON.stringify({ facts }) }),
  /** Everything stored for this person, as a plain object they can save as a file. */
  exportAccount: () => request<unknown>('/account/export'),
  /** Permanently deletes the account and all its data. */
  deleteAccount: () => request<void>('/account', { method: 'DELETE' }),
  getGoals: () => request<Goal[]>('/goals'),
  createGoal: (input: GoalInput & { category_id: number; start_date: string }) =>
    request<Goal>('/goals', { method: 'POST', body: JSON.stringify(input) }),
  updateGoal: (id: number, input: GoalInput) =>
    request<Goal>(`/goals/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteGoal: (id: number) => request<void>(`/goals/${id}`, { method: 'DELETE' }),
  getShares: () => request<SharesList>('/shares'),
  /** Invites someone by email. Looks the same whether or not they have an account. */
  createShare: (email: string) => request<void>('/shares', { method: 'POST', body: JSON.stringify({ email }) }),
  acceptShare: (id: number) => request<void>(`/shares/${id}/accept`, { method: 'POST' }),
  /** Revokes a share you made, or declines / leaves one shared with you. */
  deleteShare: (id: number) => request<void>(`/shares/${id}`, { method: 'DELETE' }),
  getShareWeek: (id: number, q: { from: string; to: string; week: string; today: string; tz: string }) =>
    request<ShareWeek>(`/shares/${id}/week?${new URLSearchParams(q)}`),
  getReminder: () => request<ReminderSetting>('/reminder'),
  saveReminder: (input: ReminderSetting) =>
    request<ReminderSetting>('/reminder', { method: 'PUT', body: JSON.stringify(input) }),
  getPushKey: () => request<{ key: string }>('/push/key'),
  savePushSubscription: (subscription: PushSubscriptionJSON) =>
    request<void>('/push/subscription', { method: 'POST', body: JSON.stringify(subscription) }),
  deletePushSubscription: (endpoint: string) =>
    request<void>('/push/subscription', { method: 'DELETE', body: JSON.stringify({ endpoint }) }),
  getMoods: (from: string, to: string) =>
    request<DayMood[]>(`/moods?from=${from}&to=${to}`),
  setMood: (day: string, mood: number) =>
    request<DayMood>(`/moods/${day}`, { method: 'PUT', body: JSON.stringify({ mood }) }),
  clearMood: (day: string) => request<void>(`/moods/${day}`, { method: 'DELETE' }),
  /** Gives every event named one of `from` the name `to`. With `category_id`, all of them (and any already named `to`) move to that category too. */
  renameEvents: (input: { from: string[]; to: string; category_id?: number }) =>
    request<{ renamed: number }>('/events/rename', { method: 'POST', body: JSON.stringify(input) }),
  getIgnoredNamePairs: () => request<{ name_a: string; name_b: string }[]>('/events/ignored-pairs'),
  /** Remembers that these names are different events, so they aren't suggested for merging again. */
  ignoreNamePairs: (pairs: { a: string; b: string }[]) =>
    request<void>('/events/ignored-pairs', { method: 'POST', body: JSON.stringify({ pairs }) }),
  deleteEvent: (id: number) => request<void>(`/events/${id}`, { method: 'DELETE' }),
  /** Removes the event created with this client_id, if there is one. Succeeds either way. */
  deleteEventByClientId: (clientId: string) =>
    request<void>(`/events/by-client/${clientId}`, { method: 'DELETE' }),
}
