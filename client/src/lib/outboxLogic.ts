import type { EventInput, TimeEvent } from '@/lib/api'

/**
 * The outbox is the list of changes made on this device that the server hasn't confirmed yet.
 * Each event has at most one entry, and editing or deleting an event rewrites its entry rather
 * than stacking requests: editing a not-yet-synced event rewrites its create, deleting one
 * cancels it, and repeated edits of a synced event collapse into one update.
 *
 * This file is pure (no storage, no network) so the rules are easy to test.
 */

type Common = {
  /** Unique per event: "c:<client_id>" for creates, "s:<server id>" for updates and deletes. */
  key: string
  /** Bumped on every change, so the sync can tell if an entry was edited while it was in flight. */
  rev: number
  /** Why the server rejected it (the entry is then "failed" and is not retried). */
  error?: string
}

export type CreateEntry = Common & {
  kind: 'create'
  client_id: string
  input: EventInput
  /**
   * Set (and saved) just before the create is first sent. From then on the server may already
   * have the event even if we never saw the answer, so deleting it can't just forget the entry.
   */
  attempted?: boolean
  /** Deleted by the user after an attempt: the sync removes it from the server by client_id. */
  cancelled?: boolean
}
export type UpdateEntry = Common & {
  kind: 'update'
  id: number
  input: EventInput
  source: TimeEvent['source']
}
export type DeleteEntry = Common & { kind: 'delete'; id: number }
export type OutboxEntry = CreateEntry | UpdateEntry | DeleteEntry

/** An event as shown in the app: the server's data with the outbox applied on top. */
export type ViewEvent = TimeEvent & {
  syncState: 'synced' | 'pending' | 'failed'
  syncError?: string
}

/** What an edit or delete needs to know about the event it targets. */
export type EventRef = Pick<TimeEvent, 'id' | 'client_id'>

/**
 * Events that exist only on this device have no server id yet. They get a negative one derived
 * from their client_id, so it is stable across reloads and never collides with a real id.
 */
export function tempId(client_id: string): number {
  const n = parseInt(client_id.replace(/-/g, '').slice(0, 7), 16) // 28 bits
  return -(n + 1)
}

export function isLocalOnly(event: Pick<TimeEvent, 'id'>): boolean {
  return event.id < 0
}

const createKey = (client_id: string) => `c:${client_id}`
const serverKey = (id: number) => `s:${id}`

/** A stable identity for an event: it survives a pending create being confirmed by the server. */
export function eventIdentity(event: Pick<TimeEvent, 'id' | 'client_id'>): string {
  return event.client_id ?? `id:${event.id}`
}

/** The outbox key of the entry that affects this event (if there is one). */
export function entryKeyFor(ref: EventRef): string {
  return isLocalOnly(ref) && ref.client_id ? createKey(ref.client_id) : serverKey(ref.id)
}

function withoutKey(entries: OutboxEntry[], key: string): OutboxEntry[] {
  return entries.filter((e) => e.key !== key)
}

function nextRev(entries: OutboxEntry[], key: string): number {
  return (entries.find((e) => e.key === key)?.rev ?? 0) + 1
}

export function queueCreate(entries: OutboxEntry[], input: EventInput, client_id: string): OutboxEntry[] {
  const key = createKey(client_id)
  return [
    ...withoutKey(entries, key),
    { kind: 'create', key, client_id, input: { ...input, client_id }, rev: nextRev(entries, key) },
  ]
}

/** Edit an event. A not-yet-synced event has its create rewritten; a synced one gets one update. */
export function queueEdit(
  entries: OutboxEntry[],
  ref: EventRef,
  input: EventInput,
  source: TimeEvent['source'],
): OutboxEntry[] {
  if (isLocalOnly(ref)) {
    const client_id = ref.client_id
    if (!client_id) return entries
    const key = createKey(client_id)
    const existing = entries.find((e) => e.key === key)
    if (!existing || existing.kind !== 'create' || existing.cancelled) return entries
    return entries.map((e) =>
      e.key === key
        ? {
            kind: 'create',
            key,
            client_id,
            input: { ...input, client_id },
            rev: e.rev + 1,
            ...(existing.attempted ? { attempted: true } : {}),
          }
        : e,
    )
  }
  const key = serverKey(ref.id)
  return [
    ...withoutKey(entries, key),
    { kind: 'update', key, id: ref.id, input, source, rev: nextRev(entries, key) },
  ]
}

/**
 * Delete an event. A not-yet-synced event is simply forgotten, the server never hears of it,
 * unless its create was already sent: the server may have it even if we never saw the answer,
 * so the entry is kept (cancelled) and the sync deletes it from the server by client_id.
 */
export function queueDelete(entries: OutboxEntry[], ref: EventRef): OutboxEntry[] {
  if (isLocalOnly(ref)) {
    if (!ref.client_id) return entries
    const key = createKey(ref.client_id)
    const existing = entries.find((e) => e.key === key)
    if (!existing) return entries
    if (existing.kind === 'create' && existing.attempted) {
      if (existing.cancelled) return entries
      const { error: _error, ...rest } = existing
      return entries.map((e) => (e.key === key ? { ...rest, cancelled: true, rev: existing.rev + 1 } : e))
    }
    return withoutKey(entries, key)
  }
  const key = serverKey(ref.id)
  return [...withoutKey(entries, key), { kind: 'delete', key, id: ref.id, rev: nextRev(entries, key) }]
}

/** Drop a pending change and go back to what the server has (used to discard a failed entry). */
export function discardEntry(entries: OutboxEntry[], key: string): OutboxEntry[] {
  return withoutKey(entries, key)
}

/** Record that a create is about to be sent. Not a user change, so the rev stays the same. */
export function markAttempted(entries: OutboxEntry[], key: string): OutboxEntry[] {
  const entry = entries.find((e) => e.key === key)
  if (!entry || entry.kind !== 'create' || entry.attempted) return entries
  return entries.map((e) => (e.key === key ? { ...entry, attempted: true } : e))
}

export function markFailed(entries: OutboxEntry[], key: string, rev: number, error: string): OutboxEntry[] {
  return entries.map((e) => (e.key === key && e.rev === rev ? { ...e, error } : e))
}

/** Clear failure flags so the entries are tried again. */
export function retryFailed(entries: OutboxEntry[]): OutboxEntry[] {
  return entries.map((e) => {
    if (!e.error) return e
    const { error: _error, ...rest } = e
    return rest as OutboxEntry
  })
}

/** Creates first, then updates, then deletes. Entries that failed are skipped. */
export function nextEntries(entries: OutboxEntry[]): OutboxEntry[] {
  const order = { create: 0, update: 1, delete: 2 } as const
  return entries.filter((e) => !e.error).sort((a, b) => order[a.kind] - order[b.kind])
}

/**
 * Called after the server accepted an entry. Decides what is left in the outbox.
 * `saved` is the server's event for creates and updates.
 */
export function resolveEntry(
  entries: OutboxEntry[],
  sent: OutboxEntry,
  saved: Pick<TimeEvent, 'id' | 'source'> | null,
): OutboxEntry[] {
  const current = entries.find((e) => e.key === sent.key)

  if (sent.kind === 'create') {
    if (!current) {
      // The outbox was cleared while the create was in flight: the event now exists on the
      // server, so it needs a real delete.
      return saved ? queueDelete(entries, { id: saved.id, client_id: null }) : entries
    }
    if (current.kind !== 'create') return entries
    // We sent a delete-by-client_id for a cancelled create: done unless something changed since.
    if (sent.cancelled) return current.rev === sent.rev ? withoutKey(entries, sent.key) : entries
    // Deleted while the create was in flight: it landed, so the cancelled entry stays queued and
    // the next pass deletes it from the server.
    if (current.cancelled) return entries
    if (current.rev !== sent.rev && saved) {
      // Edited while in flight: the create landed with the old values, so follow up with an update.
      return [
        ...withoutKey(entries, sent.key),
        {
          kind: 'update',
          key: serverKey(saved.id),
          id: saved.id,
          input: current.input,
          source: saved.source,
          rev: 1,
        },
      ]
    }
    return withoutKey(entries, sent.key)
  }

  // Updates and deletes: if it was changed again while in flight, the newer entry stays queued.
  if (current && current.rev !== sent.rev) return entries
  return withoutKey(entries, sent.key)
}

const minutesBetween = (start: string, end: string) =>
  Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000)

export type Range = { from: string; to: string }

function inRange(start: string, range?: Range): boolean {
  if (!range) return true
  const t = new Date(start).getTime()
  return t >= new Date(range.from).getTime() && t < new Date(range.to).getTime()
}

function stateOf(entry: OutboxEntry): Pick<ViewEvent, 'syncState' | 'syncError'> {
  return entry.error ? { syncState: 'failed', syncError: entry.error } : { syncState: 'pending' }
}

/**
 * The server's events with the outbox applied: deleted events are hidden, edited ones show their
 * new values, and events created on this device are added. If `range` is given, only events
 * starting inside it are returned (an edit can move an event into or out of the range).
 */
export function mergeEvents(server: TimeEvent[], entries: OutboxEntry[], range?: Range): ViewEvent[] {
  const pendingCreates = new Set(
    entries.flatMap((e) => (e.kind === 'create' ? [e.client_id] : [])),
  )
  const deleted = new Set(entries.flatMap((e) => (e.kind === 'delete' ? [e.id] : [])))
  const updates = new Map(
    entries.flatMap((e) => (e.kind === 'update' ? [[e.id, e] as const] : [])),
  )
  const serverById = new Map(server.map((s) => [s.id, s]))

  const result: ViewEvent[] = []

  for (const s of server) {
    if (deleted.has(s.id) || updates.has(s.id)) continue
    // The server already has this create (e.g. the response was lost): don't show it twice.
    if (s.client_id && pendingCreates.has(s.client_id)) continue
    result.push({ ...s, syncState: 'synced' })
  }

  for (const e of entries) {
    if (e.kind === 'update') {
      const base = serverById.get(e.id)
      const event: ViewEvent = {
        id: e.id,
        description: e.input.description,
        start_time: e.input.start_time,
        end_time: e.input.end_time,
        duration: minutesBetween(e.input.start_time, e.input.end_time),
        category_id: e.input.category_id,
        source: base?.source ?? e.source,
        client_id: base?.client_id ?? null,
        ...stateOf(e),
      }
      if (inRange(event.start_time, range)) result.push(event)
    } else if (e.kind === 'create') {
      if (e.cancelled) continue // deleted by the user; only waiting to be removed from the server
      const event: ViewEvent = {
        id: tempId(e.client_id),
        description: e.input.description,
        start_time: e.input.start_time,
        end_time: e.input.end_time,
        duration: minutesBetween(e.input.start_time, e.input.end_time),
        category_id: e.input.category_id,
        source: 'manual',
        client_id: e.client_id,
        ...stateOf(e),
      }
      if (inRange(event.start_time, range)) result.push(event)
    } else if (e.error) {
      // A delete the server refused: show the event again, flagged, so it can be retried or kept.
      const base = serverById.get(e.id)
      if (base) result.push({ ...base, syncState: 'failed', syncError: e.error })
    }
  }

  return result
}
