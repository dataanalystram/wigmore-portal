/**
 * M12 end-to-end suite: server-side session revocation (a copied cookie is refused after sign-out; sign out everywhere),
 * the journey template on the stage tracker, the conversation log's single live region, and the outcome review bound
 * to the version the reviewer saw (F13) over HTTP. Same harness rules as e2e-m11.mjs: every test that runs is listed in
 * the result file; nothing is skipped silently.
 * Needs a fresh seed, the dev-persona build on BASE (default http://localhost:3000) and DATABASE_URI (owner, read-only).
 * Writes test-results/e2e-m12-<browser>.json and screenshots/m12/<browser>/*.png.
 */
import { chromium, firefox, webkit } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const BROWSER = process.env.E2E_BROWSER ?? 'chromium'
const SHOTS = `screenshots/m12/${BROWSER}`
mkdirSync(SHOTS, { recursive: true }); mkdirSync('test-results', { recursive: true })
const db = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const engine = { chromium, firefox, webkit }[BROWSER]
if (!engine) throw new Error(`unknown E2E_BROWSER ${BROWSER}`)
const browser = await engine.launch()
const results = [], axeReport = [], consoleLog = []
const EXPECTED_4XX = /^(Failed to load resource: the server responded with a status of 4\d\d|.*status of 4\d\d)/
const newContext = browser.newContext.bind(browser)
browser.newContext = async (o) => {
  const c = await newContext(o)
  c.on('page', (page) => {
    page.on('console', (m) => { if (m.type() === 'error') consoleLog.push({ url: page.url(), text: m.text().slice(0, 400) }) })
    page.on('pageerror', (e) => consoleLog.push({ url: page.url(), text: `uncaught: ${String(e?.message ?? e).slice(0, 400)}` }))
  })
  return c
}
async function t(name, fn) {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); console.log(`  ok   ${name}`) }
  catch (e) { results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 800) }); console.log(`  FAIL ${name}\n       ${String(e?.message ?? e).split('\n')[0]}`) }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
const jid = async (org, objective) => (await db.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = $1 AND j.objective_key = $2 ORDER BY j.started_at LIMIT 1`, [org, objective])).rows[0]?.id
const post = (ctx, url, data = {}) => ctx.request.post(url, { headers: { origin: BASE, 'content-type': 'application/json' }, data, maxRedirects: 0 })
async function as(persona, { viewport = { width: 1440, height: 900 } } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport })
  const r = await post(ctx, '/auth/dev', { persona })
  expect(r.ok(), `sign-in ${persona}: ${r.status()}`)
  const page = await ctx.newPage()
  return { ctx, page }
}
/** A second browser holding an exact copy of another browser's session cookie (the stolen-cookie case). */
async function copyOf(ctx) {
  const cookies = (await ctx.cookies()).filter((c) => c.name.endsWith('wp_session'))
  expect(cookies.length === 1 && cookies[0].value, 'the source browser has a session cookie')
  const copy = await browser.newContext({ baseURL: BASE })
  await copy.addCookies(cookies)
  return copy
}
/** Is this browser signed in? The workspace renders (200 with content) or redirects to sign-in; a POST answers 401 when not. */
async function signedIn(ctx) {
  const page = await ctx.newPage()
  await page.goto('/workspace')
  if (await page.locator('[data-testid="sign-out"]').count() === 0) await page.waitForURL((u) => u.pathname === '/sign-in', { timeout: 10000 }).catch(() => {})
  const inside = new URL(page.url()).pathname === '/workspace' && await page.locator('[data-testid="sign-out"]').count() === 1
  await page.close()
  const api = await post(ctx, '/portal-api/preferences', { serviceEmail: false })
  expect(inside === (api.status() === 200), `page and API disagree: page signed-in=${inside}, API ${api.status()}`)
  if (!inside) expect(api.status() === 401, `signed-out API call answers ${api.status()} (want 401)`)
  return inside
}
async function axe(page, label) {
  const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  const bad = ax.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  axeReport.push({ page: label, violations: ax.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })) })
  expect(bad.length === 0, `${label}: axe serious/critical: ${bad.map((v) => `${v.id}(${v.nodes.length})`).join(', ')}`)
}
const shot = async (page, name) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' }) }

console.log(`E2E M12 against ${BASE} in ${BROWSER}`)

// ============ Item 3: server-side session revocation
await t('Sessions: a copied session cookie works while the session is live and is refused (page and API 401) after sign-out', async () => {
  const s = await as('sam')
  const stolen = await copyOf(s.ctx)
  expect(await signedIn(stolen), 'the copy works before sign-out (same session)')
  await s.page.goto('/workspace'); await s.page.click('[data-testid="sign-out"]'); await s.page.waitForURL((u) => u.pathname === '/')
  expect(!(await signedIn(s.ctx)), 'the browser that signed out is signed out')
  expect(!(await signedIn(stolen)), 'the copied cookie is refused after sign-out (server-side revocation)')
  const sam = (await db.query(`SELECT id FROM portal.principals WHERE subject = 'dev:sam'`)).rows[0].id
  expect((await db.query(`SELECT count(*)::int n FROM portal.sessions WHERE principal_id = $1 AND revoked_reason = 'sign_out'`, [sam])).rows[0].n >= 1, 'a revoked session row with reason sign_out')
  await stolen.close(); await s.ctx.close()
})

await t('Sessions: "Sign out everywhere" on the account page ends every session of that person (other browsers, copies) and nobody else’s', async () => {
  const a = await as('theo'), b = await as('theo'), other = await as('sam')
  const copy = await copyOf(b.ctx)
  expect(await signedIn(b.ctx) && await signedIn(copy) && await signedIn(other.ctx), 'all signed in before')
  await a.page.goto('/workspace/account'); await a.page.waitForSelector('[data-testid="sign-out-everywhere"]')
  await axe(a.page, 'account with sessions (theo)')
  await shot(a.page, 'account-sign-out-everywhere')
  await a.page.click('[data-testid="sign-out-everywhere"]'); await a.page.waitForURL((u) => u.pathname === '/')
  expect(!(await signedIn(a.ctx)), 'this browser signed out')
  expect(!(await signedIn(b.ctx)), 'the other browser is signed out')
  expect(!(await signedIn(copy)), 'a copy of the other browser’s cookie is refused')
  expect(await signedIn(other.ctx), 'another person stays signed in')
  const again = await as('theo'); expect(await signedIn(again.ctx), 'signing in again works')
  for (const c of [a.ctx, b.ctx, copy, other.ctx, again.ctx]) await c.close()
})

await t('Sessions: a forged sign-out from another origin revokes nothing (403) and the session stays live', async () => {
  const s = await as('mara')
  const r = await s.ctx.request.post('/auth/sign-out', { headers: { origin: 'https://evil.example.test', 'content-type': 'application/json' }, data: { everywhere: true } })
  expect(r.status() === 403, `cross-origin sign-out → ${r.status()}`)
  expect(await signedIn(s.ctx), 'still signed in')
  const bad = await post(s.ctx, '/auth/sign-out', { everywhere: 'yes' })
  expect(bad.status() === 422 && await signedIn(s.ctx), `malformed body → ${bad.status()}, session kept`)
  await s.ctx.close()
})

// ============ Item 4: journey template on the stage tracker
await t('Journey template: the stage tracker shows the seeded standard template (labels, current stage, its explanation); axe', async () => {
  const s = await as('theo')
  const tj = await jid('Tailspin Software', 'reduce-churn')
  await s.page.goto(`/workspace/journeys/${tj}`); await s.page.waitForSelector('[data-testid="journey-stages"]')
  const ol = s.page.locator('[data-testid="journey-stages"]')
  expect(await ol.getAttribute('data-template') === 'standard', `template ${await ol.getAttribute('data-template')}`)
  const labels = await ol.locator('li').evaluateAll((ls) => ls.map((l) => l.childNodes[0].textContent))
  expect(JSON.stringify(labels) === JSON.stringify(['Discovery', 'Recommendation', 'Draft proposal', 'Commercial review', 'Delivery', 'Measure']), `labels ${labels.join(' | ')}`)
  const cur = s.page.locator('[data-testid="journey-stage"]')
  expect(await cur.getAttribute('data-stage-key') === 'deliver' && await cur.getAttribute('aria-current') === 'step', 'Delivery is the current step')
  expect(((await s.page.locator('[data-testid="journey-stage-summary"]').textContent()) ?? '').includes('Milestones are delivered'), 'the current stage is explained')
  await axe(s.page, 'journey stage tracker (template)')
  await s.ctx.close()
})

// ============ Item 5: the conversation log is the one live region
await t('Conversation: an error note is announced by the log only (no role="alert" inside the live log); the log stays role=log polite', async () => {
  const s = await as('sam')
  const js = await jid('Contoso Analytics', 'improve-education')
  await s.page.goto(`/workspace/journeys/${js}/discover?mode=chat`); await s.page.waitForSelector('[data-testid="chat-current"]')
  const turn = Number(await s.page.locator('[data-testid="chat"]').getAttribute('data-turn'))
  await s.page.fill('[data-testid="chat-input"]', 'lots of them'); await s.page.press('[data-testid="chat-input"]', 'Enter')
  await s.page.waitForFunction((k) => Number(document.querySelector('[data-testid="chat"]')?.getAttribute('data-turn')) > k, turn, { timeout: 15000 })
  const log = s.page.locator('[role="log"]')
  expect(await log.count() === 1 && await log.getAttribute('aria-live') === 'polite', 'one polite log')
  expect(await log.locator('[data-tone="error"]').count() >= 1, 'the invalid answer produced an error note inside the log')
  expect(await log.locator('[role="alert"], [aria-live]').count() === 0, 'no nested alert or live region inside the log (it was announced twice)')
  // (Not page-wide: Next.js's own route announcer is a role=alert region in a shadow root, outside the log.)
  await axe(s.page, 'conversation with a validation error')
  await s.ctx.close()
})

// ============ F13 over HTTP: the review names the version
await t('Outcome review over HTTP: a verify without its version is refused (422) and a stale version is refused (409); nothing changes', async () => {
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const o = (await db.query(`SELECT id, current_version, status FROM portal.outcomes WHERE journey_id = $1 AND metric = 'Gross revenue retention'`, [tj])).rows[0]
  expect(o.status === 'verification_pending', `fixture: GRR pending (${o.status})`)
  const s = await as('avery')
  const none = await post(s.ctx, `/portal-api/outcomes/${o.id}/verification`, { action: 'verify' })
  const stale = await post(s.ctx, `/portal-api/outcomes/${o.id}/verification`, { action: 'verify', version: o.current_version - 1 })
  expect(none.status() === 422 && stale.status() === 409, `no version → ${none.status()}, stale → ${stale.status()}`)
  expect((await db.query('SELECT status FROM portal.outcomes WHERE id = $1', [o.id])).rows[0].status === 'verification_pending', 'still pending')
  await s.page.goto(`/workspace/journeys/${tj}?tab=delivery`); await s.page.waitForSelector(`[data-testid="outcome-review-${o.id}"]`)
  expect(Number(await s.page.locator(`[data-testid="outcome-review-${o.id}"]`).getAttribute('data-version')) === o.current_version, 'the review controls carry the version on screen')
  await s.ctx.close()
})

// ============ console (always last)
await t('Console: no page logged an error or an uncaught exception (expected 4xx resource lines counted separately)', async () => {
  const bad = consoleLog.filter((c) => !EXPECTED_4XX.test(c.text))
  writeFileSync(`test-results/e2e-m12-${BROWSER}-console.json`, JSON.stringify({ expected4xx: consoleLog.length - bad.length, errors: bad }, null, 2))
  expect(bad.length === 0, `${bad.length} console errors: ${bad.slice(0, 4).map((c) => `${c.url} ${c.text}`).join(' | ')}`)
})

await browser.close(); await db.end()
const failed = results.filter((r) => !r.ok)
writeFileSync(`test-results/e2e-m12-${BROWSER}.json`, JSON.stringify({ browser: BROWSER, passed: results.length - failed.length, total: results.length, results, axe: axeReport }, null, 2))
console.log(`\nE2E M12 ${BROWSER}: ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
