import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checklistItems, isNewAccount, mergeStates, ONBOARDING_START, parseState } from './onboardingLogic.ts'

describe('isNewAccount', () => {
  it('is false for accounts made before the tour existed', () => {
    assert.equal(isNewAccount('2026-11-23T10:00:00Z'), false)
  })
  it('is true for accounts made after', () => {
    assert.equal(isNewAccount('2026-12-11T10:00:00Z'), true)
    assert.equal(isNewAccount(ONBOARDING_START), true)
  })
  it('is false when the date is missing or garbage', () => {
    assert.equal(isNewAccount(undefined), false)
    assert.equal(isNewAccount('not a date'), false)
  })
})

describe('parseState / mergeStates', () => {
  it('ignores anything that is not the saved shape', () => {
    assert.deepEqual(parseState(null), { tourSeen: false, checklistDismissed: false })
    assert.deepEqual(parseState('x'), { tourSeen: false, checklistDismissed: false })
    assert.deepEqual(parseState({ tourSeen: 'yes' }), { tourSeen: false, checklistDismissed: false })
  })
  it('reads saved progress', () => {
    assert.deepEqual(parseState({ tourSeen: true }), { tourSeen: true, checklistDismissed: false })
  })
  it('only moves forward when two sources are combined', () => {
    const merged = mergeStates(
      { tourSeen: true, checklistDismissed: false },
      { tourSeen: false, checklistDismissed: true },
    )
    assert.deepEqual(merged, { tourSeen: true, checklistDismissed: true })
  })
})

describe('checklistItems', () => {
  it('starts with everything to do', () => {
    const items = checklistItems({ eventCount: 0, aiEventCount: 0, goalCount: 0, remindersOn: false })
    assert.deepEqual(items.map((i) => i.done), [false, false, false, false])
  })
  it('ticks items off from the data', () => {
    const items = checklistItems({ eventCount: 3, aiEventCount: 0, goalCount: 1, remindersOn: true })
    assert.deepEqual(items.map((i) => [i.id, i.done]), [
      ['event', true],
      ['ai', false],
      ['goal', true],
      ['reminder', true],
    ])
  })
})
