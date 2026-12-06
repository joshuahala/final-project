import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { onlineManager } from '@tanstack/react-query'
import { syncOnlineState } from './useOnline.ts'

function setBrowserOnline(onLine: boolean) {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true })
}

describe('syncOnlineState', () => {
  it('TanStack Query assumes it is online until told otherwise (why we have to sync)', () => {
    assert.equal(onlineManager.isOnline(), true)
  })

  it('starts offline when the browser says it is offline at startup', () => {
    setBrowserOnline(false)
    syncOnlineState()
    assert.equal(onlineManager.isOnline(), false)
  })

  it('starts online when the browser says it is online', () => {
    setBrowserOnline(true)
    syncOnlineState()
    assert.equal(onlineManager.isOnline(), true)
  })
})
