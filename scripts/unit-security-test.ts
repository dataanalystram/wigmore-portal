/** Security pass unit tests (docs/SECURITY-REVIEW.md F1–F3). Run: npx tsx --test scripts/unit-security-test.ts */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as collections from '../src/collections/config'
import { refuseUnauthenticatedUserCreate, throttleAuthOperations, AUTH_OP_LIMIT, Users } from '../src/collections/config'
import { MAX_KEYS, rateLimited, __resetRateLimits } from '../src/lib/publicRateLimit'
import { sessionCookieName } from '../src/auth/session'
import { scrubText } from '../src/lib/logRedact'
import { authFailureReason, securityLine, subjectHash } from '../src/lib/securityLog'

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

test('Payload admin lockout: users auth locks an account for 15 minutes after 5 failed logins', () => {
  const auth = Users.auth as unknown as { maxLoginAttempts?: number; lockTime?: number }
  assert.equal(auth.maxLoginAttempts, 5)
  assert.equal(auth.lockTime, 15 * 60 * 1000)
  const ck = (Users.auth as unknown as { cookies?: { sameSite?: string; secure?: boolean } }).cookies
  assert.equal(ck?.sameSite, 'Strict', 'F11 admin cookie SameSite=Strict')
  assert.equal(typeof ck?.secure, 'boolean', 'F11 admin cookie Secure decided by the origin')
  assert.ok((Users.hooks?.beforeOperation ?? []).includes(throttleAuthOperations), 'auth throttle hook registered')
  assert.ok((Users.hooks?.beforeOperation ?? []).includes(refuseUnauthenticatedUserCreate), 'F1 hook still registered')
})

test('Payload collections: every registered collection has explicit read/create/update/delete access functions', () => {
  const cfg = readFileSync(new URL('../src/payload.config.ts', import.meta.url), 'utf8')
  const registered = (cfg.match(/collections:\s*\[([^\]]*)\]/)?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  assert.ok(registered.length >= 8, `collections parsed from payload.config.ts: ${registered.join(', ')}`)
  const all = collections as unknown as Record<string, { slug?: string; access?: Record<string, unknown> }>
  const listed: string[] = []
  for (const name of registered) {
    const c = all[name]
    assert.ok(c?.slug, `${name} is exported from src/collections/config.ts`)
    for (const op of ['read', 'create', 'update', 'delete']) assert.equal(typeof c.access?.[op], 'function', `${c.slug}: access.${op} is an explicit function`)
    listed.push(`${c.slug}[${Object.keys(c.access ?? {}).sort().join(',')}]`)
  }
  console.log(`# collections with explicit access: ${listed.length} ${listed.join(' ')}`)
  // Anonymous callers: nothing is created, updated or deleted through any collection.
  for (const name of registered) {
    const c = all[name]
    for (const op of ['create', 'update', 'delete']) {
      const r = (c.access![op] as (a: unknown) => unknown)({ req: { user: null, context: {} } })
      assert.ok(r === false, `${c.slug}: anonymous ${op} is false (got ${JSON.stringify(r)})`)
    }
  }
})

test('F6 Payload auth throttle: login/forgot-password beyond the per-client limit is refused with 429; other operations are not', () => {
  __resetRateLimits()
  const headers = new Headers()
  const op = (operation: string) => (throttleAuthOperations as unknown as (a: unknown) => unknown)({ args: {}, operation, req: { headers, user: null, context: {} }, collection: {}, context: {} })
  for (let i = 0; i < AUTH_OP_LIMIT.max; i++) assert.doesNotThrow(() => op(i % 2 ? 'login' : 'forgotPassword'), `attempt ${i + 1}`)
  assert.throws(() => op('login'), (e: unknown) => (e as { status?: number }).status === 429, 'over the limit: 429')
  assert.doesNotThrow(() => op('read'), 'read is not throttled')
  assert.doesNotThrow(() => op('create'), 'create is not throttled here (F1 hook decides)')
  __resetRateLimits()
})

test('Security log lines: one JSON line, no PII, no log injection, subjects hashed, failure reasons are classes only', () => {
  const line = securityLine('portal.auth', { outcome: 'failure', reason: 'bad\n{"evt":"forged"} for jane.doe@example.test Bearer abc.def.ghi', subject: subjectHash('kc:user-1') })
  assert.equal(line.split('\n').length, 1, 'single line')
  const o = JSON.parse(line)
  assert.equal(o.evt, 'portal.auth'); assert.ok(!line.includes('jane.doe@example.test'), 'e-mail scrubbed'); assert.ok(!line.includes('abc.def.ghi'), 'token scrubbed')
  assert.match(o.subject, /^[0-9a-f]{16}$/); assert.ok(!line.includes('user-1'), 'subject only as a hash')
  assert.equal(subjectHash(null), null)
  assert.equal(authFailureReason(new Error('nonce mismatch')), 'nonce mismatch')
  assert.equal(authFailureReason(Object.assign(new Error('"aud" claim check failed'), { code: 'ERR_JWT_CLAIM_VALIDATION_FAILED' })), 'ERR_JWT_CLAIM_VALIDATION_FAILED')
  assert.equal(authFailureReason(new Error('user jane.doe@example.test is odd')), 'error', 'unknown messages are not echoed')
})

test('F10 Payload collection access: an editor cannot create, update or delete rules, templates, packages, objectives or question sets; may edit content variants only', () => {
  const all = collections as unknown as Record<string, { slug: string; access: Record<string, (a: unknown) => unknown> }>
  const editor = { req: { user: { id: 7, collection: 'users', roles: ['editor'] }, context: {} } }
  const admin = { req: { user: { id: 1, collection: 'users', roles: ['experience_admin'] }, context: {} } }
  const want: Record<string, Record<string, boolean>> = {
    'personalization-rules': { create: false, update: false, delete: false, readVersions: false },
    'engagement-templates': { create: false, update: false, delete: false, readVersions: false },
    packages: { create: false, update: false, delete: false, readVersions: false },
    objectives: { create: false, update: false, delete: false, readVersions: false },
    'question-sets': { create: false, update: false, delete: false, readVersions: false },
    pathways: { create: false, update: false, delete: false, readVersions: false },
    'journey-templates': { create: false, update: false, delete: false, readVersions: false }, // M12
    'content-variants': { create: true, update: true, delete: false, readVersions: false },
    users: { create: false, update: false, delete: false },
  }
  const seen: string[] = []
  for (const c of Object.values(all)) {
    if (!c || typeof c !== 'object' || !('slug' in c) || !want[c.slug]) continue
    seen.push(c.slug)
    for (const [op, ok] of Object.entries(want[c.slug])) {
      assert.equal(typeof c.access[op], 'function', `${c.slug}.${op} explicit`)
      assert.equal(c.access[op](editor) === true, ok, `${c.slug}: editor ${op} → ${ok}`)
      assert.equal(c.access[op](admin), true, `${c.slug}: experience_admin ${op} → true`)
    }
  }
  assert.deepEqual(seen.sort(), Object.keys(want).sort(), 'every collection checked')
})
