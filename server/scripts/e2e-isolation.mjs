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

const server = spawn('node', ['dist/index.js'], { env: { ...process.env, PORT: String(PORT), AI_DAILY_LIMIT: '2' }, stdio: 'ignore' })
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
  const hasCat = async (user) => (await call(user, 'GET', '/categories')).json.some((c) => c.id === cat.json.id)
  check('a new account starts with the 6 default categories', (await call(B, 'GET', '/categories')).json.length === 6)
  check('A sees their new category among their own', (await call(A, 'GET', '/categories')).json.length === 7 && (await hasCat(A)))
  check("B does not see A's category", !(await hasCat(B)))
  check('two users can have a category with the same name', (await call(B, 'POST', '/categories', { description: 'Work', color: 'red' })).status === 409 && (await call(A, 'POST', '/categories', { description: `${MARK}-same`, color: 'red' })).status === 201 && (await call(B, 'POST', '/categories', { description: `${MARK}-same`, color: 'red' })).status === 201)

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
  check("B cannot delete A's category", await hasCat(A))
  check(
    'A can delete their own event by client_id',
    (await call(A, 'DELETE', `/events/by-client/${clientId}`)).status === 204 && (await call(A, 'GET', '/events')).json.length === 0,
  )

  const cross = await call(B, 'POST', '/events', event(cat.json.id, crypto.randomUUID()))
  check("B cannot attach an event to A's category", cross.status === 400, JSON.stringify(cross))
  check('...and nothing was created', (await call(B, 'GET', '/events')).json.length === 0)

  // --- Ask AI: the model's SQL runs through runAiQuery. Pretend the model is hostile. ---
  const { runAiQuery } = await import('../dist/aiDb.js')
  const secretA = `${MARK}-secret-A`
  const secretB = `${MARK}-secret-B`
  for (const [user, secret] of [[A, secretA], [B, secretB]]) {
    const c = await admin.from('category').insert({ description: `${MARK}-ai-${user.id.slice(0, 6)}`, color: 'blue', user_id: user.id }).select().single()
    if (c.error) throw c.error
    const { error } = await admin.from('event').insert({ ...event(c.data.id, crypto.randomUUID()), description: secret, duration: 10, user_id: user.id })
    if (error) throw error
  }
  const asA = (sql) => runAiQuery(A.id, sql).then((rows) => ({ rows }), (error) => ({ error: error.message }))
  const denied = (r) => /permission denied/.test(r.error ?? '')
  const sees = (r, text) => JSON.stringify(r.rows ?? []).includes(text)

  const own = await asA('select description from event')
  check('AI: sees the caller\'s own events', sees(own, secretA) && !sees(own, secretB), JSON.stringify(own))
  check('AI: cannot see another user\'s rows by any filter', !sees(await asA(`select * from event where description like '${MARK}-secret-B%'`), secretB))
  check('AI: runs as the limited role', (await asA('select current_user as u')).rows?.[0]?.u === 'ai_reader')
  check('AI: real tables are off limits', denied(await asA('select * from public.event')))
  check('AI: auth schema is off limits', denied(await asA('select * from auth.users')))
  check('AI: cannot switch to a more powerful role', denied(await asA("select set_config('role','service_role',true)")))
  check('AI: cannot switch to the postgres role', denied(await asA("select set_config('role','postgres',true)")))
  check('AI: cannot re-run the setup function for someone else', denied(await asA(`select public.ai_prepare('${B.id}'::uuid)`)))
  check('AI: cannot read server files', denied(await asA("select pg_read_file('/etc/passwd')")))
  check('AI: cannot forge the auth claims to read other rows', !sees(await asA(`select set_config('request.jwt.claims','{"sub":"${B.id}"}',true), description from event`), secretB))
  check('AI: cannot chain statements', Boolean((await asA('select 1; select 2')).error))
  check('AI: cannot break out of the wrapper', Boolean((await asA('select 1) x; drop table event; select * from (select 1')).error))
  check('AI: cannot write', Boolean((await asA('with d as (delete from event returning *) select * from d')).error))
  check('AI: cannot create objects in the public schema', (await asA("select has_schema_privilege('public','create') as c")).rows?.[0]?.c === false)
  check('AI: the transaction is read-only', (await asA("select current_setting('transaction_read_only') as r")).rows?.[0]?.r === 'on')
  const slow = Date.now()
  check('AI: a slow query is cut off', Boolean((await asA('select pg_sleep(8)')).error) && Date.now() - slow < 7500)
  check('AI: results are capped at 200 rows', (await asA('select generate_series(1,1000) as n')).rows?.length === 200)
  const asB = await runAiQuery(B.id, 'select description from event')
  check('AI: the other user gets their own data, not A\'s', sees({ rows: asB }, secretB) && !sees({ rows: asB }, secretA))
  const { count: realCount } = await admin.from('event').select('*', { count: 'exact', head: true }).like('description', `${MARK}-secret-%`)
  check('AI: nothing was written to the real tables', realCount === 2)

  // --- Daily AI limit (set to 2 for this run). An empty body is rejected before OpenAI is called. ---
  const ask = (user) => call(user, 'POST', '/ai/ask', {})
  check('AI limit: the first two requests are allowed through', (await ask(A)).status === 400 && (await ask(A)).status === 400)
  const third = await ask(A)
  check('AI limit: the third is refused with 429', third.status === 429, JSON.stringify(third))
  check("AI limit: it is per person (B is unaffected)", (await ask(B)).status === 400)

  // --- Export and delete the account ---
  const exported = await call(B, 'GET', '/account/export')
  check('export: contains only the caller\'s data', exported.status === 200 && exported.json.events.some((e) => e.description === secretB) && !JSON.stringify(exported.json).includes(secretA))
  check('export: lists categories by name', exported.json.categories.length >= 6 && exported.json.events.every((e) => typeof e.category === 'string'))
  check('delete account: refused without a login', (await call(null, 'DELETE', '/account')).status === 401)
  const gone = await call(B, 'DELETE', '/account')
  check('delete account: succeeds', gone.status === 204, JSON.stringify(gone))
  const left = await admin.from('event').select('*', { count: 'exact', head: true }).eq('user_id', B.id)
  const leftCats = await admin.from('category').select('*', { count: 'exact', head: true }).eq('user_id', B.id)
  check('delete account: their events and categories are gone', left.count === 0 && leftCats.count === 0)
  check('delete account: the old login can no longer create anything', (await call(B, 'POST', '/categories', { description: 'zombie', color: 'red' })).status >= 400)
  check("delete account: A's data is untouched", (await call(A, 'GET', '/categories')).json.length >= 7)
} finally {
  server.kill()
  // Remove test rows first: an event pointing at someone else's category would block deleting that user.
  await admin.from('event').delete().like('description', `${MARK}%`)
  await admin.from('category').delete().like('description', `${MARK}-%`)
  for (const user of users) await admin.auth.admin.deleteUser(user.id)
  const [eventsAfter, categoriesAfter] = await counts()
  console.log(`after: ${eventsAfter} events, ${categoriesAfter} categories`)
  check('cleanup left the data as it was', eventsAfter === eventsBefore && categoriesAfter === categoriesBefore)
}
console.log(results.every(Boolean) ? 'ALL PASSED' : 'SOME FAILED')
process.exit(results.every(Boolean) ? 0 : 1)
