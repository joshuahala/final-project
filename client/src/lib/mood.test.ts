import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayKey, moodFor, MOODS } from './mood.ts'

test('moods are numbered 1 to 5 in order', () => {
  assert.deepEqual(MOODS.map((m) => m.value), [1, 2, 3, 4, 5])
})

test('moodFor finds a mood, or nothing', () => {
  assert.equal(moodFor(5)?.label, 'Great')
  assert.equal(moodFor(null), undefined)
  assert.equal(moodFor(9), undefined)
})

test('dayKey uses the local date', () => {
  assert.equal(dayKey(new Date(2026, 11, 9, 23, 59)), '2026-12-09')
  assert.equal(dayKey(new Date(2026, 0, 5, 0, 0)), '2026-01-05')
})
