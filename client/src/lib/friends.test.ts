import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FriendGoal } from './api.ts'
import { buildFriendDigest, goalMessage } from './friends.ts'

// The week of Mon Dec 7 to Sun Dec 13, 2026. "Now" is Wednesday midday, or the Monday after.
const WEEK = new Date(2026, 11, 7)
const WED = new Date(2026, 11, 9, 12, 0)
const NEXT_MON = new Date(2026, 11, 14, 9, 0)

const rows = [
  { category_id: 1, day: '2026-12-07', minutes: 120 },
  { category_id: 1, day: '2026-12-08', minutes: 90 },
  { category_id: 2, day: '2026-12-08', minutes: 60 },
  { category_id: 1, day: '2026-12-01', minutes: 50 }, // last week
  { category_id: 3, day: '2026-11-20', minutes: 999 }, // outside both weeks
]

describe('buildFriendDigest', () => {
  it('totals the week and the week before, biggest category first', () => {
    const d = buildFriendDigest({ rows, weekStart: WEEK, now: WED })
    assert.equal(d.totalMinutes, 270)
    assert.equal(d.prevTotalMinutes, 50)
    assert.equal(d.loggedDays, 2)
    assert.deepEqual(d.categories, [
      { id: 1, minutes: 210, prevMinutes: 50 },
      { id: 2, minutes: 60, prevMinutes: 0 },
    ])
    assert.equal(d.complete, false)
    assert.equal(buildFriendDigest({ rows, weekStart: WEEK, now: NEXT_MON }).complete, true)
  })
})

const g = (met: boolean, scope: FriendGoal['scope'] = 'week'): FriendGoal => ({ category_id: 1, scope, progress: met ? 1 : 0.4, met })

describe('goalMessage', () => {
  it('says nothing without goals', () => {
    assert.equal(goalMessage([], false), null)
  })

  it('celebrates when everything is met, today or this week', () => {
    assert.match(goalMessage([g(true, 'today'), g(true)], false)!, /met their goals today/)
    assert.match(goalMessage([g(true)], false)!, /this week so far/)
    assert.match(goalMessage([g(true), g(true)], true)!, /met all of their goals this week/)
  })

  it('is encouraging while goals are still open', () => {
    assert.equal(goalMessage([g(true), g(false)], false), 'Your friend is still working on their goals.')
  })

  it('sums up a finished week', () => {
    assert.match(goalMessage([g(true), g(false)], true)!, /met 1 of 2/)
    assert.match(goalMessage([g(false)], true)!, /didn't reach/)
  })
})
