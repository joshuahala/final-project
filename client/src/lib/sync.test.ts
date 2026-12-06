import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { QueryClient } from '@tanstack/react-query'

// The app runs in a browser; these tests run in Node, so provide the little it needs.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
} as Storage

// Node has no IndexedDB, so saving the outbox to the device fails (and the app carries on in
// memory, which is what the tests exercise). Keep that expected warning out of the output.
console.warn = () => {}

type Call = { method: string; path: string; body?: unknown }
let calls: Call[] = []
/** Decides the response for each request. Return a number for an empty response with that status. */
type Result = Response | number | 'network-error'
let handler: (call: Call) => Result | Promise<Result>

globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const call: Call = {
    method: init?.method ?? 'GET',
    path: String(url).replace(/^\/api/, '').split('?')[0],
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  }
  calls.push(call)
  const result = await handler(call)
  if (result === 'network-error') throw new TypeError('Failed to fetch')
  if (typeof result === 'number') {
    if (result === 204) return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ error: `status ${result}` }), { status: result })
  }
  return result
}) as typeof fetch

const { outbox } = await import('./outbox.ts')
const { requestSync } = await import('./sync.ts')

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const serverEvent = (id: number, client_id: string | null = null) => ({
  id,
  description: 'x',
  start_time: '2026-12-01T17:00:00+00:00',
  end_time: '2026-12-01T18:00:00+00:00',
  duration: 60,
  category_id: 1,
  source: 'manual',
  client_id,
})

const input = (description = 'Study') => ({
  description,
  start_time: '2026-12-01T17:00:00.000Z',
  end_time: '2026-12-01T18:00:00.000Z',
  category_id: 1,
})

const writes = () => calls.filter((c) => c.method !== 'GET')

let queryClient: QueryClient
beforeEach(async () => {
  await outbox.clear()
  calls = []
  queryClient = new QueryClient()
  // Default: the server accepts everything and returns an empty event list.
  handler = (call) => {
    if (call.method === 'GET') return ok([])
    if (call.method === 'DELETE') return 204
    return ok(serverEvent(call.method === 'POST' ? 50 : 10), call.method === 'POST' ? 201 : 200)
  }
})

describe('sync', () => {
  it('sends an offline-created event once, with its client_id, and clears the outbox', async () => {
    const client_id = outbox.create(input('a'))
    // Edited three times before syncing: still one request.
    for (const d of ['b', 'c', 'd']) {
      outbox.edit({ id: -1, client_id }, input(d), 'manual')
    }
    await requestSync(queryClient)

    assert.equal(writes().length, 1)
    assert.equal(writes()[0].method, 'POST')
    assert.equal((writes()[0].body as { description: string }).description, 'd')
    assert.equal((writes()[0].body as { client_id: string }).client_id, client_id)
    assert.equal(outbox.getAll().length, 0)
  })

  it('never contacts the server for an event created and deleted while offline', async () => {
    const client_id = outbox.create(input())
    outbox.remove({ id: -1, client_id })
    await requestSync(queryClient)
    assert.equal(calls.length, 0)
  })

  it('sends creates before updates before deletes', async () => {
    outbox.remove({ id: 7, client_id: null })
    outbox.edit({ id: 8, client_id: null }, input(), 'manual')
    outbox.create(input())
    await requestSync(queryClient)
    assert.deepEqual(writes().map((c) => `${c.method} ${c.path}`), ['POST /events', 'PUT /events/8', 'DELETE /events/7'])
    assert.equal(outbox.getAll().length, 0)
  })

  it('keeps everything when the network drops, then finishes on the next try', async () => {
    outbox.create(input('a'))
    outbox.create(input('b'))
    handler = () => 'network-error'
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 2)
    assert.equal(outbox.getAll().some((e) => e.error), false)
    assert.equal(writes().length, 1, 'stops at the first network failure')

    handler = (call) => (call.method === 'GET' ? ok([]) : ok(serverEvent(50), 201))
    calls = []
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 0)
    assert.equal(writes().length, 2)
  })

  it('retries later after a server error without flagging the entry', async () => {
    outbox.create(input())
    handler = () => 503
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1)
    assert.equal(outbox.getAll()[0].error, undefined)
  })

  it('keeps entries when the login has expired', async () => {
    store.set('time-tracker-token', 'old')
    outbox.create(input())
    handler = () => 401
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1)
    assert.equal(outbox.getAll()[0].error, undefined)
    assert.equal(store.has('time-tracker-token'), false, 'the stale token is cleared so the login form shows')
  })

  it('retries, and does not flag, a 403 or other unexpected status', async () => {
    outbox.create(input())
    handler = (call) => (call.method === 'GET' ? ok([]) : 403)
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1)
    assert.equal(outbox.getAll()[0].error, undefined)
  })

  it('flags an entry the server rejects and carries on with the rest', async () => {
    outbox.create(input('bad'))
    outbox.create(input('good'))
    handler = (call) => {
      if (call.method === 'GET') return ok([])
      return (call.body as { description: string }).description === 'bad' ? 400 : ok(serverEvent(51), 201)
    }
    await requestSync(queryClient)
    const left = outbox.getAll()
    assert.equal(left.length, 1)
    assert.match(left[0].error ?? '', /400/)
    // Flagged entries are not retried automatically.
    calls = []
    await requestSync(queryClient)
    assert.equal(writes().length, 0)
    // Until the user asks to retry.
    outbox.retryFailed()
    await requestSync(queryClient)
    assert.equal(writes().length, 1)
  })

  it('drops an update for an event that no longer exists', async () => {
    outbox.edit({ id: 9, client_id: null }, input(), 'manual')
    handler = (call) => (call.method === 'GET' ? ok([]) : 404)
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 0)
  })

  it('does not forget changes if it could not refresh afterwards', async () => {
    outbox.edit({ id: 9, client_id: null }, input('mine'), 'manual')
    handler = (call) => (call.method === 'GET' ? 'network-error' : ok(serverEvent(9)))
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1, 'still queued, so the edit does not seem to vanish')
  })

  it('survives a lost response: the same create sent again is accepted', async () => {
    const client_id = outbox.create(input())
    // The server saved it but the answer never arrived...
    handler = (call) => (call.method === 'GET' ? ok([]) : 'network-error')
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1)
    // ...so the retry carries the same client_id, which the server uses to avoid a duplicate.
    handler = (call) => (call.method === 'GET' ? ok([]) : ok(serverEvent(50, client_id), 200))
    calls = []
    await requestSync(queryClient)
    assert.equal((writes()[0].body as { client_id: string }).client_id, client_id)
    assert.equal(outbox.getAll().length, 0)
  })
})

describe('creates the server may already have', () => {
  it('saves that a create was attempted before sending it', async () => {
    outbox.create(input())
    let attemptedWhenSent: boolean | undefined
    handler = (call) => {
      if (call.method === 'POST') attemptedWhenSent = (outbox.getAll()[0] as { attempted?: boolean }).attempted
      return call.method === 'GET' ? ok([]) : ok(serverEvent(50), 201)
    }
    await requestSync(queryClient)
    assert.equal(attemptedWhenSent, true)
  })

  it('deleting an event whose create was sent but never confirmed removes it from the server by client_id', async () => {
    const client_id = outbox.create(input())
    handler = (call) => (call.method === 'GET' ? ok([]) : 'network-error') // the create may have landed
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 1)

    assert.equal(outbox.remove({ id: -1, client_id }), true)
    handler = (call) => (call.method === 'GET' ? ok([]) : 204)
    calls = []
    await requestSync(queryClient)
    assert.deepEqual(writes().map((c) => `${c.method} ${c.path}`), [`DELETE /events/by-client/${client_id}`])
    assert.equal(outbox.getAll().length, 0)
  })

  it('an event created and deleted before any attempt never reaches the server', async () => {
    const client_id = outbox.create(input())
    outbox.remove({ id: -1, client_id })
    await requestSync(queryClient)
    assert.equal(calls.length, 0)
  })

  it('sends the latest values when a create is retried after an edit', async () => {
    const client_id = outbox.create(input('first'))
    handler = (call) => (call.method === 'GET' ? ok([]) : 'network-error')
    await requestSync(queryClient)
    outbox.edit({ id: -1, client_id }, input('edited after the lost response'), 'manual')
    handler = (call) => (call.method === 'GET' ? ok([]) : ok(serverEvent(50, client_id), 201))
    calls = []
    await requestSync(queryClient)
    assert.equal((writes()[0].body as { description: string }).description, 'edited after the lost response')
    assert.equal(outbox.getAll().length, 0)
  })
})

describe('signing out during a sync', () => {
  it('does not put anything back into the cleared outbox or refetch data', async () => {
    outbox.create(input())
    handler = async (call) => {
      if (call.method === 'POST') await outbox.clear() // the user signs out while the request is out
      return call.method === 'GET' ? ok([]) : ok(serverEvent(50), 201)
    }
    await requestSync(queryClient)
    assert.equal(outbox.getAll().length, 0, 'no delete entry was queued for the event that landed')
    assert.equal(calls.filter((c) => c.method === 'GET').length, 0, 'no data was refetched after sign-out')
  })
})
