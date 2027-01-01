/**
 * M10 end-to-end suite: persona experiences, in-app engagement (keyboard, axe), rule preview, website consent both ways,
 * multichannel help routing, the evidence view, every seeded objective × relevant persona, and an interaction crawl.
 * E2E_BROWSER=chromium|firefox|webkit (default chromium). E2E_SUITE=full|core (default: full on Chromium, core elsewhere).
 * The core suite is the subset marked { core: true }; the full suite runs everything. Nothing is skipped silently: the
 * result file lists exactly the tests that ran in this browser. WebKit on Linux is Playwright's WebKit build, not Safari.
 * Needs a fresh seed, the dev-persona build on BASE (default http://localhost:3000) and DATABASE_URI (owner, read-only use).
 * Writes test-results/e2e-m10-<browser>.json, test-results/interactions.json (full) and screenshots/m10/<browser>/*.png.
 */
import { chromium, firefox, webkit } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const BROWSER = process.env.E2E_BROWSER ?? 'chromium'
const SUITE = process.env.E2E_SUITE ?? (BROWSER === 'chromium' ? 'full' : 'core')
const SHOTS = `screenshots/m10/${BROWSER}`
mkdirSync(SHOTS, { recursive: true }); mkdirSync('test-results', { recursive: true })
const db = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const engine = { chromium, firefox, webkit }[BROWSER]
if (!engine) throw new Error(`unknown E2E_BROWSER ${BROWSER}`)
const browser = await engine.launch()
const results = [], axeReport = [], consoleLog = []
const EXPECTED_4XX = /^(Failed to load resource: the server responded with a status of 4\d\d|.*status of 4\d\d)/
// Documented browser-specific failure (docs/MILESTONES.md M10, docs/COVERAGE-MATRIX.md): Playwright's WebKit on Linux reports a
// Next.js RSC prefetch (`?_rsc=`) cancelled by navigation as an uncaught "… due to access control checks." error. Counted
// and written to the console result file, never silently dropped; WebKit only, that exact shape only. Real Safari: UNTESTED.
const WEBKIT_PREFETCH_ABORT = /^uncaught: \S*[?&]_rsc=[A-Za-z0-9_-]+ due to access control checks\.?$/
// Documented harness allowance (security pass F7, docs/SECURITY-REVIEW.md): in WebKit only, Playwright's screenshotter
// appends a <style> to the page (playwright-core src/server/screenshotter.ts inPagePrepareForScreenshots: "In WebKit, sync
// the animations" + caret/animation styles); Chromium and Firefox run it in an isolated world the page's CSP does not
// cover. The portal's style-src-elem (nonce, no 'unsafe-inline') correctly refuses it. Counted only when the line is the
// exact CSP stylesheet refusal AND arrived while a screenshot was being taken (shot() window); listed in the console
// result file. The same refusal at any other time is a failure. The "CSP: no securitypolicyviolation" test proves the
// pages themselves violate nothing when no screenshot is taken.
const WEBKIT_SHOT_CSP = /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/
let shooting = 0
const newContext = browser.newContext.bind(browser)
browser.newContext = async (o) => {
  const c = await newContext(o)
  c.on('page', (page) => {
    page.on('console', (m) => { if (m.type() === 'error') consoleLog.push({ url: page.url(), text: m.text().slice(0, 400), duringScreenshot: shooting > 0 }) })
    page.on('pageerror', (e) => consoleLog.push({ url: page.url(), text: `uncaught: ${String(e?.message ?? e).slice(0, 400)}` }))
  })
  return c
}
async function t(name, fn, { core = false } = {}) {
  if (SUITE === 'core' && !core) return // not part of this browser's suite: not run, not counted (never reported as passed)
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); console.log(`  ok   ${name}`) }
  catch (e) { results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 600) }); console.log(`  FAIL ${name}\n       ${String(e?.message ?? e).split('\n')[0]}`) }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
const jid = async (org, objective) => (await db.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = $1 AND j.objective_key = $2 ORDER BY j.started_at LIMIT 1`, [org, objective])).rows[0]?.id
const principal = async (key) => (await db.query(`SELECT id FROM portal.principals WHERE subject = $1`, [`dev:${key}`])).rows[0].id
async function as(persona, { viewport = { width: 1440, height: 900 }, reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport, reducedMotion })
  const r = await ctx.request.post('/auth/dev', { headers: { origin: BASE, 'content-type': 'application/json' }, data: { persona } })
  expect(r.ok(), `sign-in ${persona}: ${r.status()}`)
  const page = await ctx.newPage()
  return { ctx, page, api: (url, data = {}) => ctx.request.post(url, { headers: { origin: BASE, 'content-type': 'application/json' }, data }) }
}
async function axe(page, label) {
  const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  const bad = ax.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  axeReport.push({ page: label, violations: ax.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })) })
  expect(bad.length === 0, `${label}: axe serious/critical: ${bad.map((v) => `${v.id}(${v.nodes.length}) at ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join(', ')}`)
  const dupT = await page.evaluate(() => { const c = {}; document.querySelectorAll('[data-testid]').forEach((e) => { const k = e.getAttribute('data-testid'); c[k] = (c[k] ?? 0) + 1 }); return Object.entries(c).filter(([, n]) => n > 1).map(([k]) => k) })
  expect(dupT.length === 0, `${label}: duplicate data-testid ${dupT.join(', ')}`)
}
const shot = async (page, name, full = false) => { if (full) await page.evaluate(() => window.scrollTo(0, 0)); shooting++; try { await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full, animations: 'disabled' }); await page.waitForTimeout(150) } finally { shooting-- } }
const attr = (page, sel, a) => page.locator(sel).first().getAttribute(a, { timeout: 10000 }).catch(() => null)
const count = async (sql, p) => (await db.query(sql, p)).rows[0].n
const consentCookie = (performance) => {
  const p = new URLSearchParams({ v: '1', pol: 'POL-COOKIE', ver: '0.2', at: new Date().toISOString() }); p.set('functional', '0'); p.set('performance', performance ? '1' : '0'); p.set('targeting', '0')
  return { name: 'wig_consent', value: p.toString(), url: BASE }
}
const focusedTestId = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.id ?? document.activeElement?.tagName)

console.log(`E2E M10 against ${BASE} in ${BROWSER} (${SUITE} suite)`)

// ============ Requirement 2: six personas, six experiences (content, recommendations, actions, emphasis, modules)
const PERSONA_EXPECT = {
  priya: { persona: 'prospect', first: 'readiness', card: 'card-prospect-academy', has: ['readiness', 'journeys', 'resources'], not: ['review-queue', 'assist-queue', 'catalogue', 'metrics'] },
  sam: { persona: 'customer', first: 'journeys', card: 'card-customer-skilljar', has: ['journeys', 'resources'], not: ['review-queue', 'assist-queue', 'catalogue', 'readiness', 'metrics'] },
  alex: { persona: 'gainsight_ae', first: 'catalogue', card: 'card-ae-pathway', has: ['catalogue', 'journeys', 'metrics'], not: ['review-queue', 'assist-queue', 'readiness'] },
  cora: { persona: 'consultant', first: 'assist-queue', card: 'card-consultant-sweep', has: ['assist-queue', 'journeys', 'metrics'], not: ['review-queue', 'catalogue', 'readiness'] },
  pat: { persona: 'partner', first: 'journeys', card: 'card-partner-scope', has: ['journeys'], not: ['proposals', 'review-queue', 'assist-queue', 'catalogue', 'readiness', 'metrics'] },
  avery: { persona: 'approver', first: 'review-queue', card: 'card-approver-checks', has: ['review-queue', 'journeys', 'metrics'], not: ['assist-queue', 'catalogue', 'readiness'] },
}
const seenExperience = {}
await t('Personas: prospect, customer, Gainsight AE, consultant, partner and approver each get their own modules, emphasis, content and actions', async () => {
  for (const [who, want] of Object.entries(PERSONA_EXPECT)) {
    const s = await as(who); await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="workspace"]')
    const persona = await attr(s.page, '[data-testid="workspace"]', 'data-persona')
    const modules = (await attr(s.page, '[data-testid="workspace"]', 'data-modules')).split(',')
    expect(persona === want.persona, `${who}: persona ${persona}`)
    expect(modules[0] === want.first, `${who}: first module ${modules[0]} (want ${want.first}) of ${modules.join(',')}`)
    for (const m of want.has) expect(modules.includes(m), `${who}: has module ${m} (${modules.join(',')})`)
    for (const m of want.not) expect(!modules.includes(m), `${who}: must not have module ${m}`)
    for (const m of modules.filter((x) => !['metrics', 'resources', 'catalogue', 'readiness'].includes(x))) expect(await s.page.locator(`[data-testid="module-${m}"]`).count() === 1 || ['proposals', 'milestones', 'outcomes'].includes(m), `${who}: module-${m} rendered`)
    const card = await attr(s.page, '[data-testid="engagement-card"]', 'data-rule')
    expect(card === want.card, `${who}: recommended card ${card} (want ${want.card})`)
    if (who === 'pat') expect(await s.page.locator('[data-testid="new-objective"]').count() === 0, 'partner cannot start objectives')
    seenExperience[who] = { modules: modules.join(','), card, next: await attr(s.page, '[data-testid="next-action"]', 'data-rule'), lead: await s.page.locator('[data-testid="persona-lead"]').textContent(), headline: await s.page.locator('h1').first().textContent() }
    await axe(s.page, `workspace ${who}`)
    await shot(s.page, `persona-${who}`, true)
    await s.ctx.close()
  }
  const v = Object.values(seenExperience)
  expect(new Set(v.map((x) => x.modules)).size === 6, `six distinct module sets: ${v.map((x) => x.modules).join(' / ')}`)
  expect(new Set(v.map((x) => x.lead)).size === 6, 'six distinct leads')
  expect(new Set(v.map((x) => x.card)).size === 6, 'six distinct recommendations')
}, { core: true })

await t('Personas: journey-stage emphasis orders focus stages first for the customer and the approver', async () => {
  for (const who of ['sam', 'avery']) {
    const s = await as(who); await s.page.goto('/workspace')
    const focus = await s.page.locator('[data-testid="journey-list"] > li').evaluateAll((ls) => ls.map((l) => l.hasAttribute('data-focus')))
    const firstNonFocus = focus.indexOf(false)
    expect(firstNonFocus === -1 || !focus.slice(firstNonFocus).includes(true), `${who}: focus rows come first (${focus.join(',')})`)
    if (focus.length) expect(await s.page.locator('[data-testid="emphasis-note"]').count() === 1, `${who}: emphasis is explained`)
    await s.ctx.close()
  }
})

// ============ Requirement 4: engagement components: keyboard, dismissal, completion, axe
await t('Engagement: readiness checklist, toggletip (keyboard, Escape) and card dismissal by keyboard; interactions recorded and dismissal suppresses', async () => {
  const s = await as('priya'); await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="engagement-checklist"]'); await s.page.waitForLoadState('networkidle')
  const pid = await principal('priya')
  expect(await attr(s.page, '[data-testid="engagement-checklist"]', 'data-rule') === 'checklist-readiness-start', 'checklist rule for a first visit')
  expect(await s.page.locator('[role="progressbar"]').count() === 1, 'checklist progress is exposed')
  expect(await s.page.locator('[data-testid^="checklist-step-"]').count() === 4, 'four steps from Payload')
  await shot(s.page, 'engagement-checklist-card')
  // Toggletip by keyboard
  await s.page.focus('[data-testid="engagement-tooltip-toggle"]'); await s.page.keyboard.press('Enter')
  expect(await attr(s.page, '[data-testid="engagement-tooltip-toggle"]', 'aria-expanded') === 'true', 'Enter opens the toggletip')
  await s.page.waitForSelector('[data-testid="engagement-tooltip-done"]')
  await axe(s.page, 'workspace prospect, toggletip open')
  await shot(s.page, 'engagement-tooltip-open')
  await s.page.keyboard.press('Escape')
  expect(await attr(s.page, '[data-testid="engagement-tooltip-toggle"]', 'aria-expanded') === 'false', 'Escape closes')
  expect(await focusedTestId(s.page) === 'engagement-tooltip-toggle', 'focus returns to the toggle')
  await s.page.keyboard.press(' '); await s.page.waitForSelector('[data-testid="engagement-tooltip-done"]')
  await s.page.focus('[data-testid="engagement-tooltip-done"]'); await s.page.keyboard.press('Enter')
  await s.page.waitForFunction(() => document.querySelector('[data-testid="engagement-tooltip-toggle"]')?.getAttribute('aria-expanded') === 'false')
  // Card dismissal by keyboard
  const corr = await attr(s.page, '[data-testid="engagement-card"]', 'data-correlation')
  expect((await attr(s.page, '[data-testid="engagement-card-dismiss"]', 'aria-label')).startsWith('Dismiss: '), 'dismiss names what it dismisses')
  await s.page.focus('[data-testid="engagement-card-dismiss"]'); await s.page.keyboard.press('Enter')
  await s.page.waitForFunction(() => !document.querySelector('[data-testid="engagement-card"]'))
  expect(await focusedTestId(s.page) === 'main', `focus moves to main after dismissal (got ${await focusedTestId(s.page)})`)
  for (let i = 0; i < 20 && !(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_dismissed' AND data->>'correlationId' = $2`, [pid, corr])); i++) await s.page.waitForTimeout(250)
  expect(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_dismissed' AND data->>'correlationId' = $2`, [pid, corr]) === 1, 'dismissal recorded once')
  expect(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_completed' AND data->>'ruleId' = 'tooltip-journeys'`, [pid]) === 1, 'toggletip completion recorded')
  await s.page.reload(); await s.page.waitForSelector('[data-testid="workspace"]')
  expect(await s.page.locator('[data-testid="engagement-card"]').count() === 0, 'dismissed card stays suppressed (frequency: suppressAfterDismiss)')
  expect(await s.page.locator('[data-testid="engagement-tooltip"]').count() === 0, 'completed toggletip is not shown again')
  await s.ctx.close()
}, { core: true })

await t('Engagement: notification and next-best-action card: CTA click recorded as an interaction; dismiss the notification by keyboard', async () => {
  const s = await as('avery'); await s.page.goto('/workspace')
  await s.page.waitForSelector('[data-testid="engagement-notification"]')
  expect(await attr(s.page, '[data-testid="engagement-notification"]', 'role') === 'status', 'notification is a status region')
  await shot(s.page, 'engagement-notification-nba')
  await axe(s.page, 'workspace approver with notification')
  const corr = await attr(s.page, '[data-testid="engagement-card"]', 'data-correlation')
  await s.page.click('[data-testid="engagement-card-cta"]'); await s.page.waitForURL('**/internal/approvals'); await s.page.waitForLoadState('networkidle')
  const pid = await principal('avery')
  for (let i = 0; i < 20 && !(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_clicked' AND data->>'correlationId' = $2`, [pid, corr])); i++) await s.page.waitForTimeout(250)
  expect(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_clicked' AND data->>'correlationId' = $2`, [pid, corr]) === 1, 'CTA click recorded')
  await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="engagement-notification-dismiss"]'); await s.page.waitForLoadState('networkidle')
  await s.page.focus('[data-testid="engagement-notification-dismiss"]'); await s.page.keyboard.press('Enter')
  await s.page.waitForFunction(() => !document.querySelector('[data-testid="engagement-notification"]'))
  await s.ctx.close()
}, { core: true })

// ============ Requirement 1: rule preview explains every condition
await t('Rule preview: consented interest matches with every condition shown; without consent the same rule is refused with the consent reason; a dismissed banner is suppressed', async () => {
  const e = await as('ezra'); await e.page.goto('/internal/rules')
  await e.page.selectOption('[data-testid="sim-preset"]', 'web-consented'); await e.page.click('[data-testid="sim-run"]')
  await e.page.waitForFunction(() => document.querySelector('[data-testid="sim-result"]')?.getAttribute('data-rule') === 'web-migration-interest', null, { timeout: 15000 })
  const checks = await e.page.locator('[data-testid="sim-eval-web-migration-interest"] .checks li').allTextContents()
  expect(checks.some((c) => c.includes('consent: performance cookies granted')), `consent gate shown: ${checks.join(' | ')}`)
  expect(checks.some((c) => c.includes('context recentAssets includes "objective_migrate-platform"')), 'leaf condition shown with its value')
  expect(await e.page.locator('[data-testid="sim-eval-web-migration-interest"] .checks li[data-pass="false"]').count() === 0, 'every check passed')
  await axe(e.page, 'rule preview with reasons')
  await shot(e.page, 'rule-preview-reasons', true)
  await e.page.selectOption('[data-testid="sim-preset"]', 'web-no-consent'); await e.page.click('[data-testid="sim-run"]')
  await e.page.waitForFunction(() => document.querySelector('[data-testid="sim-eval-web-migration-interest"]')?.getAttribute('data-eligible') === 'false', null, { timeout: 15000 })
  expect((await e.page.locator('[data-testid="sim-eval-web-migration-interest"] summary').textContent()).includes('consent: behavioural data not permitted'), 'refused for consent')
  await e.page.selectOption('[data-testid="sim-preset"]', 'dismissed-banner'); await e.page.click('[data-testid="sim-run"]')
  await e.page.waitForFunction(() => document.querySelector('[data-testid="sim-eval-banner-proposal-approved"]')?.getAttribute('data-eligible') === 'false', null, { timeout: 15000 })
  expect((await e.page.locator('[data-testid="sim-eval-banner-proposal-approved"] summary').textContent()).includes('suppressed: dismissed or completed by this person'), 'frequency: suppressed after dismissal')
  await e.ctx.close()
}, { core: true })

// ============ Requirement 3: website personalisation with and without consent
await t('Website personalisation: with no consent nothing behavioural is collected or used; with performance consent the same visit changes the overview; withdrawing stops it', async () => {
  const s = await as('mara'); const pid = await principal('mara')
  const web = () => count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event LIKE 'web:%'`, [pid])
  const direct = await (await s.api('/portal-api/track', { event: 'page_view', assetKey: 'objective_migrate-platform', path: '/explore/migrate-platform' })).json()
  expect(direct.collected === false, 'API without consent: not collected')
  await s.page.goto('/explore/migrate-platform'); await s.page.waitForLoadState('networkidle')
  await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="workspace"]')
  expect(await web() === 0, 'no behavioural rows without consent')
  expect(await attr(s.page, '[data-testid="engagement-card"]', 'data-rule') !== 'web-migration-interest', 'no behavioural card without consent')
  await shot(s.page, 'website-no-consent')
  // Grant performance cookies through the Account page (same wig_consent format as the website)
  await s.page.goto('/workspace/account'); await s.page.check('[data-testid="pref-performance-cookies"]')
  await s.page.waitForFunction(() => document.cookie.includes('performance=1'))
  await s.page.goto('/explore/migrate-platform')
  for (let i = 0; i < 40 && (await web()) === 0; i++) await s.page.waitForTimeout(250)
  expect(await web() >= 1, 'page view collected with consent')
  await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="engagement-card"]')
  expect(await attr(s.page, '[data-testid="engagement-card"]', 'data-rule') === 'web-migration-interest', 'consented interest changes the recommended card')
  await axe(s.page, 'workspace with consented behavioural card')
  await shot(s.page, 'website-consented-card', true)
  await s.page.goto('/workspace/account'); await s.page.uncheck('[data-testid="pref-performance-cookies"]')
  await s.page.waitForFunction(() => document.cookie.includes('performance=0'))
  const n = await web()
  await s.page.goto('/explore/migrate-platform'); await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(500)
  expect(await web() === n, 'nothing collected after withdrawal')
  await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="workspace"]')
  expect(await attr(s.page, '[data-testid="engagement-card"]', 'data-rule') !== 'web-migration-interest', 'earlier events are no longer used once consent is withdrawn')
  await s.ctx.close()
}, { core: true })

await t('Website personalisation: returning visit + existing customer + consent shows the welcome-back banner; dismiss by keyboard', async () => {
  const s = await as('sam'); await s.ctx.addCookies([consentCookie(true)])
  await s.page.goto('/workspace'); await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(400)
  await s.page.goto('/workspace'); await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(400)
  await s.page.goto('/workspace'); await s.page.waitForSelector('[data-testid="engagement-banner"]', { timeout: 15000 }); await s.page.waitForLoadState('networkidle')
  expect(await attr(s.page, '[data-testid="engagement-banner"]', 'data-rule') === 'banner-returning-customer', 'returning-customer banner')
  await shot(s.page, 'engagement-banner-returning')
  await axe(s.page, 'workspace with banner')
  await s.page.focus('[data-testid="engagement-banner-dismiss"]'); await s.page.keyboard.press('Enter')
  await s.page.waitForFunction(() => !document.querySelector('[data-testid="engagement-banner"]'))
  await s.page.reload(); await s.page.waitForSelector('[data-testid="workspace"]')
  expect(await s.page.locator('[data-testid="engagement-banner"]').count() === 0, 'banner suppressed after dismissal')
  await s.ctx.close()
  const n = await as('sam'); await n.ctx.addCookies([consentCookie(false)]); await n.page.goto('/workspace')
  expect(await n.page.locator('[data-testid="engagement-banner"][data-rule="banner-returning-customer"]').count() === 0, 'no banner without consent')
  await n.ctx.close()
}, { core: true })

// ============ Requirement 5: multichannel
await t('Multichannel: a customer help request reaches the customer (portal + in-app), the delegated consultant (internal); email suppressed without consent; repeat deduped; outsiders refused', async () => {
  const sj = await jid('Contoso Analytics', 'improve-education')
  const s = await as('sam')
  expect((await s.api('/portal-api/preferences', { serviceEmail: false })).ok(), 'service email off (seeded on for the reminder sweep)')
  await s.page.goto(`/workspace/journeys/${sj}`)
  await s.page.click('[data-testid="request-help"]'); await s.page.waitForSelector('[data-testid="in-app-notice"]', { timeout: 15000 })
  await shot(s.page, 'multichannel-in-app-notice')
  await axe(s.page, 'journey with in-app notice')
  const again = await (await s.api(`/portal-api/journeys/${sj}/help`, {})).json()
  expect(again.deliveries.filter((d) => d.status !== 'suppressed').every((d) => d.status === 'duplicate_suppressed'), `repeat deduped: ${JSON.stringify(again.deliveries)}`)
  await s.page.goto('/workspace/messages')
  expect(await s.page.locator('[data-testid="message-help-requested-ack"]').count() === 1, 'portal message to the customer')
  const email = s.page.locator('[data-testid="message-help-requested-email"]')
  expect(await email.count() === 1 && (await email.textContent()).includes('no consent'), 'email suppressed with the reason shown')
  await s.page.goto(`/workspace/journeys/${sj}`); await s.page.waitForLoadState('networkidle'); await s.page.focus('[data-testid="in-app-notice-dismiss"]'); await s.page.keyboard.press('Enter')
  await s.page.waitForFunction(() => !document.querySelector('[data-testid="in-app-notice"]'))
  await s.page.reload(); expect(await s.page.locator('[data-testid="in-app-notice"]').count() === 0, 'dismissed notice stays dismissed')
  await s.ctx.close()
  const c = await as('cora'); await c.page.goto('/workspace')
  expect(await c.page.locator('[data-testid="assist-help"]').count() >= 1, 'consultant sees the help request in the assist queue')
  await c.page.goto('/workspace/messages'); expect(await c.page.locator('[data-testid="message-help-requested-consultant"]').count() === 1, 'one internal notice')
  await shot(c.page, 'multichannel-consultant-notice')
  await c.ctx.close()
  const m = await as('mara'); expect((await m.api(`/portal-api/journeys/${sj}/help`)).status() === 404, 'other tenant: 404'); await m.ctx.close()
  const p = await as('pat'); expect((await p.api(`/portal-api/journeys/${sj}/help`)).status() === 403, 'partner: 403'); await p.ctx.close()
  const a = await as('avery'); expect((await a.api(`/portal-api/journeys/${sj}/help`)).status() === 403, 'approver: 403'); await a.ctx.close()
}, { core: true })

await t('Multichannel: with the service-email preference on, the help email is a preview only', async () => {
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const s = await as('theo'); await s.page.goto('/workspace/account')
  if (!(await s.page.isChecked('[data-testid="pref-service-email"]'))) { await s.page.click('[data-testid="pref-service-email"]'); await s.page.waitForFunction(() => document.querySelector('[data-testid="pref-service-email"]')?.checked === true) }
  const r = await (await s.api(`/portal-api/journeys/${tj}/help`, {})).json()
  expect(r.deliveries.find((d) => d.channel === 'email')?.status === 'previewed', `email previewed: ${JSON.stringify(r.deliveries)}`)
  await s.page.goto('/workspace/messages'); expect((await s.page.locator('[data-testid="message-help-requested-email"]').textContent()).includes('preview only'), 'preview reason shown')
  await s.page.goto('/workspace/account'); await s.page.click('[data-testid="pref-service-email"]')
  await s.ctx.close()
})

// ============ Requirement 6: evidence view
await t('Evidence: consultant traces decision → impression → interaction with rule versions and reasons; filters work; tenant-safe; customers refused', async () => {
  const c = await as('cora'); await c.page.goto('/workspace'); await c.page.waitForSelector('[data-testid="engagement-card"]')
  const corr = await attr(c.page, '[data-testid="engagement-card"]', 'data-correlation')
  await c.page.click('[data-testid="engagement-card-cta"]'); await c.page.waitForURL('**/internal')
  // Let the page's link prefetches finish before leaving: WebKit reports a prefetch cancelled by navigation as an uncaught
  // "due to access control checks" error (run 52850708857, webkit core). A person reads the page before moving on too.
  await c.page.waitForLoadState('networkidle')
  await c.page.goto('/internal/evidence'); await c.page.waitForSelector('[data-testid="evidence-table"]')
  const row = c.page.locator(`[data-testid="evidence-${corr}"]`)
  for (let i = 0; i < 10 && (await row.getAttribute('data-clicks').catch(() => '0')) !== '1'; i++) { await c.page.waitForTimeout(400); await c.page.reload() }
  expect(await row.getAttribute('data-impressions') === '1' && await row.getAttribute('data-clicks') === '1', 'decision row shows its impression and click')
  expect((await row.textContent()).includes('card-consultant-sweep'), 'rule id shown'); expect(/v\d+/.test(await row.textContent()), 'rule version shown')
  expect(await c.page.locator('[data-testid="total-decisions"]').getAttribute('data-value') !== '0', 'totals')
  const orgs = await c.page.locator('[data-testid="evidence-table"] tbody').textContent()
  expect(!/Fabrikam|Tailspin|Northwind/.test(orgs), 'consultant sees no other tenant')
  await axe(c.page, 'evidence view')
  await shot(c.page, 'evidence-view', true)
  await c.page.selectOption('[data-testid="filter-rule"]', 'help-request-route'); await c.page.click('[data-testid="filter-apply"]')
  await c.page.waitForURL(/rule=help-request-route/)
  const rules = await c.page.locator('[data-testid="evidence-table"] tbody tr').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-rule')))
  expect(rules.length >= 1 && rules.every((r) => r === 'help-request-route'), `rule filter: ${rules.join(',')}`)
  await c.page.goto('/internal/evidence?event=clicked'); const clicked = await c.page.locator('[data-testid="evidence-table"] tbody tr').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-clicks')))
  expect(clicked.length >= 1 && clicked.every((n) => Number(n) >= 1), 'interaction filter')
  // Trigger, outcome and days filters (inventory: previously only rendered, never exercised)
  await c.page.goto('/internal/evidence?trigger=portal_visit&outcome=selected&days=7')
  const tf = await c.page.locator('[data-testid="evidence-table"] tbody tr').evaluateAll((rs) => rs.map((r) => [r.querySelector('td')?.textContent ?? '', r.querySelector('td:nth-child(3) .status')?.textContent ?? '']))
  expect(tf.length >= 1 && tf.every(([w, o]) => w.includes('portal_visit') && o === 'selected'), `trigger + outcome filters: ${JSON.stringify(tf.slice(0, 3))}`)
  expect(await c.page.locator('[data-testid="filter-trigger"]').inputValue() === 'portal_visit' && await c.page.locator('[data-testid="filter-outcome"]').inputValue() === 'selected' && await c.page.locator('[data-testid="filter-days"]').inputValue() === '7', 'filters show the applied values')
  await c.page.click('[data-testid="filter-reset"]'); await c.page.waitForURL((u) => u.pathname === '/internal/evidence' && u.search === '')
  await c.ctx.close()
  const z = await as('ezra'); await z.page.goto('/internal/evidence')
  const text = await z.page.locator('main').textContent()
  expect(!/Contoso|Fabrikam|Tailspin|Northwind/.test(text), 'administrator sees no customer organisation')
  await z.ctx.close()
  for (const who of ['sam', 'priya', 'pat']) { const s = await as(who); await s.page.goto('/internal/evidence'); await s.page.waitForURL((u) => u.pathname === '/workspace', { timeout: 10000 }).catch(() => {}); expect(new URL(s.page.url()).pathname === '/workspace', `${who} redirected away`); await s.ctx.close() }
}, { core: true })

// ============ Requirement 7: every seeded objective × relevant persona
await t('Objectives × personas: every seeded objective starts a journey on its own question set for prospect, customer, AE and consultant; partner and approver are refused', async () => {
  const objs = (await db.query(`SELECT key, question_set_key FROM objectives WHERE _status = 'published' ORDER BY sort`)).rows
  expect(objs.length >= 8, `seeded objectives: ${objs.length}`)
  const first = {}
  for (const o of objs) first[o.key] = (await db.query(`SELECT q.qid FROM question_sets s JOIN question_sets_questions q ON q._parent_id = s.id WHERE s.key = $1 AND s._status = 'published' ORDER BY s.version DESC, q._order LIMIT 1`, [o.question_set_key])).rows[0]?.qid
  for (const who of ['priya', 'sam', 'alex', 'cora']) {
    const s = await as(who)
    for (const o of objs) {
      const r = await s.api('/portal-api/journeys', { objectiveKey: o.key })
      expect(r.status() === 200, `${who} × ${o.key}: start ${r.status()}`)
      const { id } = await r.json()
      await s.page.goto(`/workspace/journeys/${id}/discover`)
      const q = await attr(s.page, '[data-testid="question-form"]', 'data-qid')
      expect(q === first[o.key], `${who} × ${o.key}: first question ${q} (want ${first[o.key]})`)
    }
    await s.ctx.close()
  }
  for (const who of ['pat', 'avery', 'ezra']) {
    const s = await as(who)
    for (const o of objs) { const r = await s.api('/portal-api/journeys', { objectiveKey: o.key }); expect(r.status() === 403, `${who} × ${o.key}: ${r.status()} (want 403)`) }
    await s.ctx.close()
  }
})

// ============ Requirement 7: interaction crawl (links resolve, controls have names); output for docs/INTERACTION-INVENTORY.md
await t('Interaction crawl: every link, button, form control and config control on every persona page has a name; every internal link resolves', async () => {
  const sj = await jid('Contoso Analytics', 'improve-education'), tj = await jid('Tailspin Software', 'reduce-churn')
  const plan = { anon: ['/', '/sign-in', '/explore/improve-education'],
    sam: ['/workspace', '/workspace/messages', '/workspace/account', ...['summary', 'recommendation', 'roadmap', 'proposal', 'delivery', 'activity'].map((x) => `/workspace/journeys/${sj}?tab=${x}`), `/workspace/journeys/${sj}/discover`],
    theo: [`/workspace/journeys/${tj}?tab=delivery`], priya: ['/workspace'], alex: ['/workspace', '/internal'], cora: ['/workspace', '/internal', '/internal/evidence', `/workspace/journeys/${sj}?tab=delivery`],
    pat: ['/workspace'], avery: ['/workspace', '/internal/approvals', '/internal/evidence'], ezra: ['/internal/rules', '/internal/evidence'] }
  const inventory = [], checked = new Map(), problems = []
  for (const [who, pages] of Object.entries(plan)) {
    const s = who === 'anon' ? await (async () => { const ctx = await browser.newContext({ baseURL: BASE }); return { ctx, page: await ctx.newPage() } })() : await as(who)
    for (const path of pages) {
      await s.page.goto(path); await s.page.waitForLoadState('networkidle')
      const els = await s.page.evaluate(() => [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="tab"]')].map((e) => ({
        tag: e.tagName.toLowerCase(), type: e.getAttribute('type'), testId: e.getAttribute('data-testid'), href: e.getAttribute('href'),
        name: (e.getAttribute('aria-label') || (e.labels && e.labels[0]?.textContent) || e.textContent || e.getAttribute('title') || e.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 80),
        disabled: e.hasAttribute('disabled'), hidden: !(e.offsetParent || e.getClientRects().length), inForm: !!e.closest('form') })))
      for (const e of els) {
        inventory.push({ persona: who, page: path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), ...e })
        if (!e.hidden && !e.name && e.tag !== 'input' && e.tag !== 'select' && e.tag !== 'textarea') problems.push(`${who} ${path}: ${e.tag}[${e.testId ?? '?'}] has no accessible name`)
        if (e.tag === 'a' && e.href && e.href.startsWith('/') && !e.href.startsWith('/admin') && !checked.has(`${who}:${e.href.split('#')[0]}`)) {
          const target = e.href.split('#')[0] || '/'
          const r = await s.ctx.request.get(target, { maxRedirects: 5 })
          checked.set(`${who}:${target}`, r.status())
          if (r.status() >= 400) problems.push(`${who} ${path}: link ${target} → ${r.status()}`)
        }
      }
    }
    await s.ctx.close()
  }
  writeFileSync('test-results/interactions.json', JSON.stringify({ browser: BROWSER, at: new Date().toISOString(), elements: inventory, links: Object.fromEntries(checked) }, null, 2))
  expect(problems.length === 0, problems.slice(0, 12).join(' | '))
})

// ============ Requirement 8: new screens at three breakpoints, no overflow, axe clean
await t('Responsive: engagement components, the evidence view and the rule preview at desktop, tablet and mobile', async () => {
  for (const [w, h, tag] of [[1440, 900, 'desktop'], [834, 1112, 'tablet'], [390, 844, 'mobile']]) {
    for (const [who, path, name] of [['priya', '/workspace', 'prospect'], ['cora', '/internal/evidence', 'evidence'], ['ezra', '/internal/rules', 'rules'], ['avery', '/workspace', 'approver']]) {
      const s = await as(who, { viewport: { width: w, height: h }, reducedMotion: 'reduce' })
      await s.page.goto(path); await s.page.waitForLoadState('networkidle')
      if (name === 'rules') { await s.page.selectOption('[data-testid="sim-preset"]', 'web-consented'); await s.page.click('[data-testid="sim-run"]'); await s.page.waitForSelector('[data-testid="sim-result"]') }
      if (name === 'prospect' && await s.page.locator('[data-testid="engagement-tooltip-toggle"]').count()) await s.page.click('[data-testid="engagement-tooltip-toggle"]')
      const over = await s.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(over <= 1, `${tag} ${name}: horizontal overflow ${over}px`)
      const tight = await s.page.evaluate(() => [...document.querySelectorAll('select')].flatMap((sel) => { const cs = getComputedStyle(sel); const cx = document.createElement('canvas').getContext('2d'); cx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20; return [...sel.options].filter((o) => cx.measureText(o.text).width > room).map((o) => o.text) }))
      expect(tight.length === 0, `${tag} ${name}: select options cut off: ${tight.join(' | ')}`)
      // Design round 2 (run 52850708857): tables no longer crush into one-word columns. The evidence table fits its panel at every
      // width (cards below 900px); the rule table fits at desktop and as cards on phones (tablet keeps a scrollable table).
      if (name === 'evidence' || (name === 'rules' && tag !== 'tablet')) {
        const hidden = await s.page.evaluate((sel) => { const w = document.querySelector(sel)?.closest('.table-wrap'); return w ? w.scrollWidth - w.clientWidth : 0 }, name === 'evidence' ? '[data-testid="evidence-table"]' : '[data-testid="rule-table"]')
        expect(hidden <= 1, `${tag} ${name}: table fits its panel (${hidden}px hidden)`)
      }
      if (name === 'evidence') expect(!/\b1 rules\b/.test(await s.page.locator('main').textContent()), `${tag} evidence: "1 rule", not "1 rules"`)
      if (name === 'prospect') {
        const repeated = await s.page.locator('[data-testid="journey-list"] li').evaluateAll((ls) => ls.filter((l) => { const t = l.querySelector('strong')?.textContent?.trim(); const m = l.querySelector('strong + span')?.textContent?.trim() ?? ''; return t && m.startsWith(t) }).length)
        expect(repeated === 0, `${tag} prospect: ${repeated} journey rows repeat their title in the meta line`)
      }
      await axe(s.page, `${tag} ${name}`)
      await shot(s.page, `bp-${tag}-${name}`, tag !== 'desktop')
      await s.ctx.close()
    }
  }
})

await t('Console: no page logged an error or an uncaught exception (expected 4xx resource lines counted separately)', async () => {
  const aborted = BROWSER === 'webkit' ? consoleLog.filter((c) => WEBKIT_PREFETCH_ABORT.test(c.text)) : []
  const shotCsp = BROWSER === 'webkit' ? consoleLog.filter((c) => c.duringScreenshot && WEBKIT_SHOT_CSP.test(c.text)) : []
  const bad = consoleLog.filter((c) => !EXPECTED_4XX.test(c.text) && !aborted.includes(c) && !shotCsp.includes(c))
  writeFileSync(`test-results/e2e-m10-${BROWSER}-console.json`, JSON.stringify({ expected4xx: consoleLog.length - bad.length - aborted.length - shotCsp.length, webkitPrefetchAborts: aborted, webkitScreenshotStyleRefusals: shotCsp, errors: bad }, null, 2))
  if (shotCsp.length) console.log(`       documented WebKit harness difference: ${shotCsp.length} Playwright screenshot-injected <style> refused by the CSP (listed in the console result file)`)
  if (aborted.length) console.log(`       documented WebKit difference: ${aborted.length} cancelled RSC prefetch(es) reported as "access control checks" (listed in the console result file)`)
  expect(bad.length === 0, `${bad.length} console errors: ${bad.slice(0, 4).map((c) => `${c.url} ${c.text}`).join(' | ')}`)
}, { core: true })

await browser.close(); await db.end()
const failed = results.filter((r) => !r.ok)
writeFileSync(`test-results/e2e-m10-${BROWSER}.json`, JSON.stringify({ browser: BROWSER, suite: SUITE, passed: results.length - failed.length, total: results.length, results, axe: axeReport }, null, 2))
console.log(`\nE2E M10 ${BROWSER} (${SUITE}): ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
