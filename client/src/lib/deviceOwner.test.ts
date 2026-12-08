import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { claimDevice, releaseDevice } from './deviceOwner.ts'

function fakeStore(initial?: string) {
  const data = new Map<string, string>()
  if (initial) data.set('timefulness-device-owner', initial)
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    owner: () => data.get('timefulness-device-owner') ?? null,
  }
}

describe('claimDevice', () => {
  it("wipes the device when a different person signs in, and only then", async () => {
    const store = fakeStore('alice')
    let wipes = 0
    await claimDevice('bob', async () => void wipes++, store)
    assert.equal(wipes, 1)
    assert.equal(store.owner(), 'bob')
  })

  it("keeps the data when the same person signs back in", async () => {
    const store = fakeStore('alice')
    let wipes = 0
    await claimDevice('alice', async () => void wipes++, store)
    assert.equal(wipes, 0)
  })

  it('claims a device with no owner without wiping (an existing install keeps its unsynced changes)', async () => {
    const store = fakeStore()
    let wipes = 0
    await claimDevice('alice', async () => void wipes++, store)
    assert.equal(wipes, 0)
    assert.equal(store.owner(), 'alice')
  })

  it('does not take ownership if the wipe fails', async () => {
    const store = fakeStore('alice')
    await assert.rejects(claimDevice('bob', () => Promise.reject(new Error('disk')), store))
    assert.equal(store.owner(), 'alice')
  })

  it('release forgets the owner', () => {
    const store = fakeStore('alice')
    releaseDevice(store)
    assert.equal(store.owner(), null)
  })
})
