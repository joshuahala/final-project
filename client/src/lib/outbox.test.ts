import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { EventInput } from './api.ts'
import { createOutbox } from './outbox.ts'
import { tempId, type OutboxEntry } from './outboxLogic.ts'
import type { OutboxStorage } from './outboxStorage.ts'

console.warn = () => {} // expected in the failure tests

const input = (description = 'Study'): EventInput => ({
  description,
  start_time: '2026-12-01T17:00:00.000Z',
  end_time: '2026-12-01T18:00:00.000Z',
  category_id: 1,
})

/** One saved outbox shared by several "tabs", with change notifications between them. */
function sharedStorage() {
  const data = new Map<string, OutboxEntry>()
  const tabs = new Set<{ listener: () => void }>()
  const failReads = { value: false }

  function tab(): OutboxStorage {
    const me = { listener: () => {} }
    tabs.add(me)
    return {
      async loadAll() {
        if (failReads.value) throw new Error('read failed')
        return [...data.values()]
      },
      async write({ set, remove }) {
        await Promise.resolve() // storage is asynchronous
        for (const e of set) data.set(e.key, e)
        for (const k of remove) data.delete(k)
      },
      notifyChange() {
        for (const other of tabs) if (other !== me) other.listener()
      },
      onRemoteChange(listener) {
        me.listener = listener
        return () => tabs.delete(me)
      },
    }
  }
  return { data, tab, failReads }
}

const settle = () => new Promise((r) => setTimeout(r, 20))

describe('saving', () => {
  it('stores each entry under its own key and removes only what was deleted', async () => {
    const s = sharedStorage()
    const a = createOutbox(s.tab())
    const one = a.create(input('one'))
    a.create(input('two'))
    await settle()
    assert.equal(s.data.size, 2)
    a.remove({ id: tempId(one), client_id: one })
    await settle()
    assert.equal(s.data.size, 1)
  })

  it('restores saved entries on load', async () => {
    const s = sharedStorage()
    const first = createOutbox(s.tab())
    first.create(input('kept'))
    await settle()
    const reopened = createOutbox(s.tab())
    await reopened.load()
    assert.equal(reopened.getAll().length, 1)
  })

  it('saves that a create was attempted before it is sent', async () => {
    const s = sharedStorage()
    const a = createOutbox(s.tab())
    a.create(input())
    const key = a.getAll()[0].key
    await a.markAttempted(key)
    assert.equal((s.data.get(key) as { attempted?: boolean }).attempted, true)
  })

  it('a failed read cannot wipe what was saved: later writes only touch their own entries', async () => {
    const s = sharedStorage()
    const first = createOutbox(s.tab())
    first.create(input('saved earlier'))
    await settle()

    s.failReads.value = true
    const reopened = createOutbox(s.tab())
    await reopened.load() // fails, carries on with nothing in memory
    reopened.create(input('new'))
    await settle()
    assert.equal(s.data.size, 2, 'the earlier entry is still saved')

    s.failReads.value = false
    await reopened.load() // a failed load can be retried
    assert.equal(reopened.getAll().length, 2)
  })
})

describe('two tabs', () => {
  it('keep each other\'s entries instead of overwriting them', async () => {
    const s = sharedStorage()
    const tabA = createOutbox(s.tab())
    const tabB = createOutbox(s.tab())
    tabA.create(input('from A'))
    tabB.create(input('from B'))
    await settle()
    assert.equal(s.data.size, 2)
    assert.equal(tabA.getAll().length, 2, 'A picked up B\'s entry')
    assert.equal(tabB.getAll().length, 2, 'B picked up A\'s entry')
  })

  it('propagate a removal, e.g. one tab confirming the other\'s change', async () => {
    const s = sharedStorage()
    const tabA = createOutbox(s.tab())
    const tabB = createOutbox(s.tab())
    tabA.create(input())
    await settle()
    assert.equal(tabB.getAll().length, 1)
    tabB.resolve(tabB.getAll()[0], { id: 50, source: 'manual' })
    await settle()
    assert.equal(tabA.getAll().length, 0)
  })

  it('tell subscribers when another tab changed the outbox', async () => {
    const s = sharedStorage()
    const tabA = createOutbox(s.tab())
    const tabB = createOutbox(s.tab())
    let heard = 0
    tabB.subscribeRemote(() => heard++)
    tabA.create(input())
    await settle()
    assert.equal(heard, 1)
  })

  it('both end up with both entries when they add at the same moment', async () => {
    const s = sharedStorage()
    const tabA = createOutbox(s.tab())
    const tabB = createOutbox(s.tab())
    tabA.create(input('from A'))
    tabB.create(input('from B'))
    await settle()
    assert.equal(tabB.getAll().length, 2)
    assert.equal(s.data.size, 2)
  })
})

describe('clear', () => {
  it('removes everything, saved and in memory, and bumps the epoch', async () => {
    const s = sharedStorage()
    const a = createOutbox(s.tab())
    a.create(input())
    await settle()
    const before = a.getEpoch()
    await a.clear()
    assert.equal(a.getAll().length, 0)
    assert.equal(s.data.size, 0)
    assert.equal(a.getEpoch(), before + 1)
  })
})

describe('stale edits', () => {
  it('edit and remove return false for an event that is no longer queued', () => {
    const a = createOutbox(sharedStorage().tab())
    const ref = { id: tempId('3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab'), client_id: '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab' }
    assert.equal(a.edit(ref, input(), 'manual'), false)
    assert.equal(a.remove(ref), false)
  })

  it('edit and remove return true when they change something', () => {
    const a = createOutbox(sharedStorage().tab())
    assert.equal(a.edit({ id: 10, client_id: null }, input(), 'manual'), true)
    assert.equal(a.remove({ id: 10, client_id: null }), true)
  })
})
