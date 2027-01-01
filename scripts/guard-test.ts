/** Guard tests: the dev persona switcher cannot be built for production; sessions; validation caps. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

const loadConfig = (env: Record<string, string>) => spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./next.config.mjs').then(()=>console.log('LOADED'))"], { env: { ...process.env, PORTAL_DEV_PERSONAS: '', PORTAL_ENV: '', VERCEL_ENV: '', ...env }, encoding: 'utf8' })
test('next.config refuses dev personas with PORTAL_ENV=production', () => {
  const r = loadConfig({ PORTAL_DEV_PERSONAS: 'enabled', PORTAL_ENV: 'production' })
  assert.notEqual(r.status, 0); assert.match(r.stderr, /Refusing to build/)
})
test('next.config refuses dev personas with VERCEL_ENV=production', () => {
  const r = loadConfig({ PORTAL_DEV_PERSONAS: 'enabled', VERCEL_ENV: 'production' })
  assert.notEqual(r.status, 0)
})
test('next.config loads for production without personas, and for local with personas', () => {
  assert.match(loadConfig({ PORTAL_ENV: 'production' }).stdout, /LOADED/)
  assert.match(loadConfig({ PORTAL_DEV_PERSONAS: 'enabled', PORTAL_ENV: 'local' }).stdout, /LOADED/)
})
test('devPersonasEnabled is false unless explicitly enabled and not production', async () => {
  const { devPersonasEnabled } = await import('../src/auth/devPersonas')
  const save = { ...process.env }
  process.env.PORTAL_DEV_PERSONAS = ''; assert.equal(devPersonasEnabled(), false)
  process.env.PORTAL_DEV_PERSONAS = 'enabled'; process.env.PORTAL_ENV = 'production'; assert.equal(devPersonasEnabled(), false)
  process.env.PORTAL_ENV = 'local'; assert.equal(devPersonasEnabled(), true)
  Object.assign(process.env, save)
})
test('session cookie: sealed, tamper-evident, expires', async () => {
  process.env.PORTAL_SESSION_KEY ??= 'x'.repeat(40)
  const { seal, readSessionToken } = await import('../src/auth/session')
  const sid = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'
  const t = await seal({ sub: 'dev:sam', sid, src: 'dev', started: Math.floor(Date.now() / 1000) }, 60)
  assert.equal((await readSessionToken(t))?.sub, 'dev:sam')
  assert.equal((await readSessionToken(t))?.sid, sid)
  assert.equal(await readSessionToken(t.slice(0, -4) + 'AAAA'), null)
  const old = await seal({ sub: 'dev:sam', sid, src: 'dev', started: Math.floor(Date.now() / 1000) - 9 * 3600 }, 60)
  assert.equal(await readSessionToken(old), null)
  // M12: a sealed cookie without a server-side session id (every cookie minted before db/portal/008) is not a session.
  assert.equal(await readSessionToken(await seal({ sub: 'dev:sam', src: 'dev', started: Math.floor(Date.now() / 1000) }, 60)), null)
})
