import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isBannerDue, isIosDevice, isMobileDevice, MAX_DISMISSALS, parseNag, REMIND_AFTER_MS } from './installLogic.ts'

describe('isBannerDue', () => {
  it('shows when never dismissed', () => {
    assert.equal(isBannerDue(parseNag(null), 1000), true)
  })

  it('waits after a dismissal, then asks again', () => {
    const nag = { dismissals: 1, lastDismissedAt: 1000 }
    assert.equal(isBannerDue(nag, 1000 + REMIND_AFTER_MS - 1), false)
    assert.equal(isBannerDue(nag, 1000 + REMIND_AFTER_MS), true)
  })

  it('stops after enough dismissals', () => {
    assert.equal(isBannerDue({ dismissals: MAX_DISMISSALS, lastDismissedAt: 0 }, 1e15), false)
  })
})

describe('isIosDevice', () => {
  it('detects iPhone and iPadOS-as-Mac', () => {
    assert.equal(isIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 'iPhone', 5), true)
    assert.equal(isIosDevice('Mozilla/5.0 (Macintosh)', 'MacIntel', 5), true)
    assert.equal(isIosDevice('Mozilla/5.0 (Macintosh)', 'MacIntel', 0), false)
    assert.equal(isIosDevice('Mozilla/5.0 (Linux; Android 14)', 'Linux armv8l', 5), false)
  })
})

describe('isMobileDevice', () => {
  it('is true on phones and tablets, false on computers', () => {
    assert.equal(isMobileDevice('Mozilla/5.0 (Linux; Android 14)', false, true), true)
    assert.equal(isMobileDevice('Mozilla/5.0 (iPhone)', true, true), true)
    assert.equal(isMobileDevice('Mozilla/5.0 (Windows NT 10.0)', false, true), true) // touch-only
    assert.equal(isMobileDevice('Mozilla/5.0 (Windows NT 10.0)', false, false), false)
  })
})
