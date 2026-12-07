import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AuthRetryableFetchError, AuthApiError, type Session } from '@supabase/supabase-js'
import { tokenFrom } from './session.ts'

const session = { access_token: 'tok' } as Session

describe('tokenFrom', () => {
  it('returns the token when there is a session', () => {
    assert.equal(tokenFrom({ data: { session }, error: null }), 'tok')
  })

  it('returns null when signed out, so the login form shows', () => {
    assert.equal(tokenFrom({ data: { session: null }, error: null }), null)
    const revoked = new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found')
    assert.equal(tokenFrom({ data: { session: null }, error: revoked }), null)
  })

  it('throws a network error, not null, when the token could not be renewed (offline or outage)', () => {
    const offline = new AuthRetryableFetchError('fetch failed', 0)
    assert.throws(() => tokenFrom({ data: { session: null }, error: offline }), TypeError)
  })
})
