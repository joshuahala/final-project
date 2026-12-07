// Manual end-to-end check that users cannot see or change each other's data.
//
//   npm run build && npm run e2e:isolation        (run from server/)
//
// Runs the BUILT server against the real Supabase project in .env, with two throwaway accounts.
// It deletes everything it created, and reports if your row counts changed. Never run it in CI:
// it creates and deletes users on whatever project the .env points at.
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import dotenv from 'dotenv'
import ws from 'ws'
import { createClient } from '@supabase/supabase-js'

dotenv.config({ path: '../.env' })
const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env
const options = { auth: { persistSession: false }, realtime: { transport: ws } }
const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, options)
const PORT = 3457
const MARK = 'e2e-isolation'
const results = []

function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`)
}

async function makeUser(label) {
  const email = `${MARK}-${label}-${crypto.randomUUID().slice(0, 8)}@example.test`
  const password = crypto.randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const signedIn = await createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, options).auth.signInWithPassword({ email, password })
  if (signedIn.error) throw signedIn.error
  return { id: data.user.id, token: signedIn.data.session.access_token }
}

async function call(user, method, path, body) {
  const res = await fetch(`http://localhost:${PORT}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null }
}

const counts = async () =>
  (await Promise.all(['event', 'category'].map((t) => admin.from(t).select('*', { count: 'exact', head: true })))).map((r) => r.count)

const [eventsBefore, categoriesBefore] = await counts()
console.log(`before: ${eventsBefore} events, ${categoriesBefore} categories`)

const server = spawn('node', ['dist/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' })
const users = []
try {
  await new Promise((r) => setTimeout(r, 2500))
  const A = await makeUser('a')
  users.push(A)
  const B = await makeUser('b')
  users.push(B)

  const start = new Date(Date.now() + 400 * 86400e3)
  const event = (category_id, client_id) => ({
    description: MARK,
    start_time: start.toISOString(),
    end_time: new Date(start.getTime() + 600000).toISOString(),
    category_id,
    client_id,
  })

  check('no token is rejected', (await call(null, 'GET', '/categories')).status === 401)
  check('a garbage token is rejected', (await call({ token: 'abc.def.ghi' }, 'GET', '/categories')).status === 401)

  const cat = await call(A, 'POST', '/categories', { description: `${MARK}-${A.id.slice(0, 6)}`, color: 'blue' })
  check('A can create a category', cat.status === 201, JSON.stringify(cat))
  check('A sees only their own categories', (await call(A, 'GET', '/categories')).json.length === 1)
  check("B sees none of A's categories", (await call(B, 'GET', '/categories')).json.length === 0)

  const clientId = crypto.randomUUID()
  const first = await call(A, 'POST', '/events', event(cat.json.id, clientId))
  const retry = await call(A, 'POST', '/events', event(cat.json.id, clientId))
  check('A can create an event', first.status === 201, JSON.stringify(first))
  check('retrying the same client_id does not duplicate', retry.status === 201 && retry.json.id === first.json.id, JSON.stringify(retry))
  check('A sees their event', (await call(A, 'GET', '/events')).json.length === 1)
  check("B sees none of A's events", (await call(B, 'GET', '/events')).json.length === 0)
  check("B cannot edit A's event", (await call(B, 'PUT', `/events/${first.json.id}`, event(cat.json.id))).status === 404)
  await call(B, 'DELETE', `/events/${first.json.id}`)
  await call(B, 'DELETE', `/events/by-client/${clientId}`)
  check("B cannot delete A's event (by id or by client_id)", (await call(A, 'GET', '/events')).json.length === 1)
  await call(B, 'DELETE', `/categories/${cat.json.id}`)
  check("B cannot delete A's category", (await call(A, 'GET', '/categories')).json.length === 1)
  check(
    'A can delete their own event by client_id',
    (await call(A, 'DELETE', `/events/by-client/${clientId}`)).status === 204 && (await call(A, 'GET', '/events')).json.length === 0,
  )

  // Not closed until the database gets a composite foreign key (multi-user step 4).
  const cross = await call(B, 'POST', '/events', event(cat.json.id, crypto.randomUUID()))
  console.log(`INFO  B attaching an event to A's category -> HTTP ${cross.status} (should become 400/409 after step 4)`)
} finally {
  server.kill()
  // Remove test rows first: an event pointing at someone else's category would block deleting that user.
  await admin.from('event').delete().eq('description', MARK)
  await admin.from('category').delete().like('description', `${MARK}-%`)
  for (const user of users) await admin.auth.admin.deleteUser(user.id)
  const [eventsAfter, categoriesAfter] = await counts()
  console.log(`after: ${eventsAfter} events, ${categoriesAfter} categories`)
  check('cleanup left the data as it was', eventsAfter === eventsBefore && categoriesAfter === categoriesBefore)
}
console.log(results.every(Boolean) ? 'ALL PASSED' : 'SOME FAILED')
process.exit(results.every(Boolean) ? 0 : 1)
