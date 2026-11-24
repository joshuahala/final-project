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
}

export type EventInput = {
  description: string
  start_time: string // ISO string with offset (toISOString() is fine)
  end_time: string
  category_id: number
}

// Requests go to /api, which the Vite dev server proxies to the Express server.
const BASE = '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body?.error === 'string') message = body.error
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message)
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
  deleteEvent: (id: number) => request<void>(`/events/${id}`, { method: 'DELETE' }),
}
