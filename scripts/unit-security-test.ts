/** Security pass unit tests (docs/SECURITY-REVIEW.md F1–F3). Run: npx tsx --test scripts/unit-security-test.ts */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { refuseUnauthenticatedUserCreate } from '../src/collections/config'
import { MAX_KEYS, rateLimited, __resetRateLimits } from '../src/lib/publicRateLimit'
import { sessionCookieName } from '../src/auth/session'
import { scrubText } from '../src/lib/logRedact'

const call = (operation: string, user: unknown, context: Record<string, unknown> = {}) =>
  (refuseUnauthenticatedUserCreate as unknown as (a: unknown) => unknown)({ args: { data: {} }, operation, req: { user, context, t: undefined }, collection: {}, context })

test('F1 payload users: no self-registration; first-register with an empty users table is refused too', () => {
  assert.throws(() => call('create', null), /forbidden|not allowed/i, 'anonymous create (first-register) refused')
  assert.throws(() => call('create', { roles: ['editor'] }), /forbidden|not allowed/i, 'an editor cannot create users')
  assert.doesNotThrow(() => call('create', { roles: ['experience_admin'] }), 'an experience admin can')
  assert.doesNotThrow(() => call('create', null, { seedAdmin: true }), 'the seed (local API, context.seedAdmin) can')
  assert.doesNotThrow(() => call('login', null), 'other operations untouched (login stays subject to lockout)')
})

test('F2 rate limiter: flooding new keys never resets a bucket that is being hit', () => {
  __resetRateLimits()
  const now = 1_000_000
  for (let i = 0; i < 5; i++) rateLimited('victim-bucket', 5, 60_000, now + i)
  assert.equal(rateLimited('victim-bucket', 5, 60_000, now + 6), true, 'limited after 5')
  for (let i = 0; i < MAX_KEYS + 50; i++) rateLimited(`flood-${i}`, 5, 60_000, now + 7)
  assert.equal(rateLimited('victim-bucket', 5, 60_000, now + 8), true, 'still limited after the key flood (was reset by clear() before)')
})

test('F3 session cookie: __Host- prefix on https origins only', () => {
  assert.equal(sessionCookieName('https://portal.example.test'), '__Host-wp_session')
  assert.equal(sessionCookieName('http://localhost:3000'), 'wp_session')
})

test('F4 logs: scrubText removes params, e-mail addresses, bearer tokens, JWTs and echoed DB input', () => {
  const out = scrubText('failed for jane.doe@example.test with Bearer abc.def.ghi and eyJhbGciOiJkaXIi.eyJzdWIiOiJ4In0.sig; invalid input syntax for type uuid: "not-a-uuid\'--" params: secret,values')
  for (const leak of ['jane.doe@example.test', 'abc.def.ghi', 'eyJhbGciOiJkaXIi', "not-a-uuid'--", 'secret,values']) assert.ok(!out.includes(leak), `${leak} leaked: ${out}`)
  assert.match(out, /\[email\]/)
})
