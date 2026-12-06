import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { EventInput, TimeEvent } from './api.ts'
import {
  eventIdentity,
  markAttempted,
  mergeEvents,
  nextEntries,
  markFailed,
  queueCreate,
  queueDelete,
  queueEdit,
  resolveEntry,
  retryFailed,
  tempId,
  type OutboxEntry,
} from './outboxLogic.ts'

const CID = '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab'
const CID2 = '9d1e0f77-aaaa-4bbb-8ccc-1234567890ab'

const input = (over: Partial<EventInput> = {}): EventInput => ({
  description: 'Study',
  start_time: '2026-12-01T17:00:00.000Z',
  end_time: '2026-12-01T18:00:00.000Z',
  category_id: 2,
  ...over,
})

const serverEvent = (over: Partial<TimeEvent> = {}): TimeEvent => ({
  id: 10,
  description: 'Lunch',
  start_time: '2026-12-01T19:00:00.000Z',
  end_time: '2026-12-01T19:30:00.000Z',
  duration: 30,
  category_id: 1,
  source: 'manual',
  client_id: null,
  ...over,
})

/** Checks that `actual` has (at least) the given fields. */
function matches(actual: unknown, expected: Record<string, unknown>) {
  const a = actual as Record<string, unknown>
  for (const [k, v] of Object.entries(expected)) assert.deepEqual(a[k], v, `field "${k}"`)
}

const inputOf = (e: OutboxEntry) => (e as { input: EventInput }).input

describe('tempId', () => {
  it('is negative, stable, and differs between events', () => {
    assert.ok(tempId(CID) < 0)
    assert.equal(tempId(CID), tempId(CID))
    assert.notEqual(tempId(CID), tempId(CID2))
  })
})

describe('coalescing', () => {
  it('editing a pending create rewrites the create and keeps its client_id', () => {
    let q: OutboxEntry[] = queueCreate([], input(), CID)
    q = queueEdit(q, { id: tempId(CID), client_id: CID }, input({ description: 'Study hard' }), 'manual')
    assert.equal(q.length, 1)
    matches(q[0], { kind: 'create', client_id: CID, rev: 2 })
    matches(inputOf(q[0]), { description: 'Study hard', client_id: CID })
  })

  it('deleting a pending create just removes it', () => {
    let q = queueCreate([], input(), CID)
    q = queueDelete(q, { id: tempId(CID), client_id: CID })
    assert.deepEqual(q, [])
  })

  it('repeated edits of a synced event collapse into one update', () => {
    let q: OutboxEntry[] = []
    q = queueEdit(q, { id: 10, client_id: null }, input({ description: 'a' }), 'manual')
    q = queueEdit(q, { id: 10, client_id: null }, input({ description: 'b' }), 'manual')
    q = queueEdit(q, { id: 10, client_id: null }, input({ description: 'c' }), 'manual')
    assert.equal(q.length, 1)
    matches(q[0], { kind: 'update', id: 10, rev: 3 })
    assert.equal(inputOf(q[0]).description, 'c')
  })

  it('deleting an edited synced event replaces the update with a delete', () => {
    let q = queueEdit([], { id: 10, client_id: null }, input(), 'manual')
    q = queueDelete(q, { id: 10, client_id: null })
    assert.equal(q.length, 1)
    matches(q[0], { kind: 'delete', id: 10 })
  })

  it('ignores an edit of a pending create that no longer exists', () => {
    assert.deepEqual(queueEdit([], { id: tempId(CID), client_id: CID }, input(), 'manual'), [])
  })
})

describe('order and failures', () => {
  it('sends creates, then updates, then deletes, and skips failed entries', () => {
    let q: OutboxEntry[] = []
    q = queueDelete(q, { id: 1, client_id: null })
    q = queueEdit(q, { id: 2, client_id: null }, input(), 'manual')
    q = queueCreate(q, input(), CID)
    q = queueCreate(q, input(), CID2)
    q = markFailed(q, `c:${CID2}`, 1, 'bad')
    assert.deepEqual(nextEntries(q).map((e) => e.kind), ['create', 'update', 'delete'])
    assert.equal(nextEntries(retryFailed(q)).length, 4)
  })

  it('markFailed ignores an entry that changed since it was sent', () => {
    let q = queueCreate([], input(), CID)
    q = queueEdit(q, { id: tempId(CID), client_id: CID }, input(), 'manual') // rev 2
    assert.equal(markFailed(q, `c:${CID}`, 1, 'bad')[0].error, undefined)
  })
})

describe('resolveEntry', () => {
  it('removes an entry the server accepted', () => {
    const q = queueCreate([], input(), CID)
    assert.deepEqual(resolveEntry(q, q[0], { id: 50, source: 'manual' }), [])
  })

  it('turns a create edited while in flight into an update of the new server id', () => {
    const sentQ = queueCreate([], input(), CID)
    const sent = sentQ[0]
    const edited = queueEdit(sentQ, { id: tempId(CID), client_id: CID }, input({ description: 'Fixed' }), 'manual')
    const after = resolveEntry(edited, sent, { id: 50, source: 'manual' })
    assert.equal(after.length, 1)
    matches(after[0], { kind: 'update', id: 50 })
    assert.equal(inputOf(after[0]).description, 'Fixed')
  })

  it('queues a delete for a create that was cancelled while in flight', () => {
    const sent = queueCreate([], input(), CID)[0]
    const after = resolveEntry([], sent, { id: 50, source: 'manual' })
    assert.equal(after.length, 1)
    matches(after[0], { kind: 'delete', id: 50 })
  })

  it('keeps an update that was changed again while in flight', () => {
    const first = queueEdit([], { id: 10, client_id: null }, input({ description: 'a' }), 'manual')
    const sent = first[0]
    const second = queueEdit(first, { id: 10, client_id: null }, input({ description: 'b' }), 'manual')
    assert.deepEqual(resolveEntry(second, sent, { id: 10, source: 'manual' }), second)
  })
})

describe('mergeEvents', () => {
  it('returns server events untouched when the outbox is empty', () => {
    const merged = mergeEvents([serverEvent()], [])
    assert.equal(merged.length, 1)
    assert.equal(merged[0].syncState, 'synced')
  })

  it('adds pending creates, flagged as pending', () => {
    const merged = mergeEvents([serverEvent()], queueCreate([], input(), CID))
    assert.equal(merged.length, 2)
    const added = merged.find((e) => e.client_id === CID)!
    matches(added, { description: 'Study', duration: 60, syncState: 'pending', id: tempId(CID) })
  })

  it('hides deleted events and shows edited ones with new values', () => {
    const server = [serverEvent({ id: 10 }), serverEvent({ id: 11, description: 'Gym' })]
    let q = queueDelete([], { id: 10, client_id: null })
    q = queueEdit(q, { id: 11, client_id: null }, input({ description: 'Gym 2' }), 'manual')
    const merged = mergeEvents(server, q)
    assert.deepEqual(merged.map((e) => e.id), [11])
    matches(merged[0], { description: 'Gym 2', syncState: 'pending', duration: 60 })
  })

  it('does not show a create twice if the server already has it', () => {
    const server = [serverEvent({ id: 99, client_id: CID, description: 'Study' })]
    const merged = mergeEvents(server, queueCreate([], input(), CID))
    assert.equal(merged.length, 1)
    assert.equal(merged[0].syncState, 'pending')
  })

  it('filters by range, including events moved into or out of it', () => {
    const range = { from: '2026-12-02T07:00:00.000Z', to: '2026-12-03T07:00:00.000Z' }
    const server = [
      serverEvent({ id: 10, start_time: '2026-12-02T20:00:00.000Z', end_time: '2026-12-02T21:00:00.000Z' }),
    ]
    // Moved out of the range:
    const movedOut = queueEdit([], { id: 10, client_id: null }, input(), 'manual')
    assert.deepEqual(mergeEvents(server, movedOut, range), [])
    // Another event moved into the range (the server's list for this range doesn't have it):
    const movedIn = queueEdit(
      [],
      { id: 77, client_id: null },
      input({ start_time: '2026-12-02T15:00:00.000Z', end_time: '2026-12-02T16:00:00.000Z' }),
      'ai',
    )
    const merged = mergeEvents([], movedIn, range)
    assert.equal(merged.length, 1)
    matches(merged[0], { id: 77, source: 'ai' })
    // A create outside the range stays out:
    assert.deepEqual(mergeEvents([], queueCreate([], input(), CID), range), [])
  })

  it('marks failed entries and shows a refused delete again', () => {
    let q = queueCreate([], input(), CID)
    q = markFailed(q, `c:${CID}`, 1, 'Category no longer exists')
    matches(mergeEvents([], q)[0], { syncState: 'failed', syncError: 'Category no longer exists' })

    let d = queueDelete([], { id: 10, client_id: null })
    d = markFailed(d, 's:10', 1, 'nope')
    const merged = mergeEvents([serverEvent({ id: 10 })], d)
    assert.equal(merged.length, 1)
    matches(merged[0], { id: 10, syncState: 'failed' })
  })
})

describe('deleting a create that may already be on the server', () => {
  const ref = { id: tempId(CID), client_id: CID }

  it('keeps the entry as cancelled once the create has been attempted', () => {
    let q = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    q = queueDelete(q, ref)
    assert.equal(q.length, 1)
    matches(q[0], { kind: 'create', cancelled: true, attempted: true, rev: 2 })
  })

  it('still forgets a create that was never attempted', () => {
    assert.deepEqual(queueDelete(queueCreate([], input(), CID), ref), [])
  })

  it('hides a cancelled create, and the server copy of it if the server has one', () => {
    let q = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    q = queueDelete(q, ref)
    assert.deepEqual(mergeEvents([], q), [])
    assert.deepEqual(mergeEvents([serverEvent({ id: 50, client_id: CID })], q), [])
  })

  it('ignores edits to a cancelled create', () => {
    let q = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    q = queueDelete(q, ref)
    assert.equal(queueEdit(q, ref, input({ description: 'x' }), 'manual'), q)
  })

  it('keeps the attempted flag when a pending create is edited', () => {
    let q = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    q = queueEdit(q, ref, input({ description: 'Study more' }), 'manual')
    matches(q[0], { attempted: true, rev: 2 })
  })

  it('a cancelled create sent as a delete is removed once the server accepts it', () => {
    let q = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    q = queueDelete(q, ref)
    assert.deepEqual(resolveEntry(q, q[0], null), [])
  })

  it('a create deleted while in flight stays queued so the next pass deletes it from the server', () => {
    const attempted = markAttempted(queueCreate([], input(), CID), `c:${CID}`)
    const sent = attempted[0]
    const cancelled = queueDelete(attempted, ref)
    assert.equal(resolveEntry(cancelled, sent, { id: 50, source: 'manual' }), cancelled)
  })

  it('markAttempted does not change the rev', () => {
    const q = queueCreate([], input(), CID)
    assert.equal(markAttempted(q, `c:${CID}`)[0].rev, q[0].rev)
  })
})

describe('stale references', () => {
  it('edit and delete report no change for a pending create that is no longer queued', () => {
    // The sync confirmed the create and cleared it, but a form still holds the temporary id.
    const gone: OutboxEntry[] = []
    const ref = { id: tempId(CID), client_id: CID }
    assert.equal(queueEdit(gone, ref, input(), 'manual'), gone)
    assert.equal(queueDelete(gone, ref), gone)
  })

  it('eventIdentity is the same for a pending event and its confirmed version', () => {
    const pending = mergeEvents([], queueCreate([], input(), CID))[0]
    const confirmed = serverEvent({ id: 50, client_id: CID })
    assert.equal(eventIdentity(pending), eventIdentity(confirmed))
    assert.equal(eventIdentity(serverEvent({ id: 7 })), 'id:7')
  })
})
