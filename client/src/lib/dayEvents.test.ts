import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { TimeEvent } from './api.ts'
import { pickDayEvents } from './dayEvents.ts'

const ev = (id: number, start_time: string): TimeEvent => ({
  id,
  description: `e${id}`,
  start_time,
  end_time: start_time,
  duration: 30,
  category_id: 1,
  source: 'manual',
  client_id: null,
})

const from = '2026-12-02T07:00:00.000Z'
const to = '2026-12-03T07:00:00.000Z'
const inDay = ev(1, '2026-12-02T20:00:00+00:00')
const otherDay = ev(2, '2026-12-05T20:00:00+00:00')

describe('pickDayEvents', () => {
  it('returns undefined when there is no data at all', () => {
    assert.equal(pickDayEvents({ all: undefined, allUpdatedAt: 0, day: undefined, dayUpdatedAt: 0, from, to }), undefined)
  })

  it('uses the day query when there is no full list', () => {
    const day = [inDay]
    assert.equal(pickDayEvents({ all: undefined, allUpdatedAt: 0, day, dayUpdatedAt: 5, from, to }), day)
  })

  it('uses the full list, filtered to the day, when there is no day query (e.g. offline)', () => {
    const picked = pickDayEvents({ all: [inDay, otherDay], allUpdatedAt: 5, day: undefined, dayUpdatedAt: 0, from, to })
    assert.deepEqual(picked?.map((e) => e.id), [1])
  })

  it('prefers whichever is newer', () => {
    const day = [ev(9, '2026-12-02T20:00:00+00:00')]
    const all = [inDay, otherDay]
    assert.deepEqual(pickDayEvents({ all, allUpdatedAt: 10, day, dayUpdatedAt: 5, from, to })?.map((e) => e.id), [1])
    assert.equal(pickDayEvents({ all, allUpdatedAt: 5, day, dayUpdatedAt: 10, from, to }), day)
  })

  it('includes an event starting exactly at the start of the day, in either timestamp format', () => {
    const atStart = ev(3, '2026-12-02T07:00:00+00:00')
    const atEnd = ev(4, '2026-12-03T07:00:00+00:00')
    const picked = pickDayEvents({ all: [atStart, atEnd], allUpdatedAt: 5, day: undefined, dayUpdatedAt: 0, from, to })
    assert.deepEqual(picked?.map((e) => e.id), [3], 'start is inclusive, end is exclusive')
  })
})
