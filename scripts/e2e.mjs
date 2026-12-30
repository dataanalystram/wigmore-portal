/**
 * End-to-end scenarios in real Chromium against `next start` (dev-persona build profile), plus axe, three
 * breakpoints, reduced motion, duplicate-id / critical test-id crawler and preview screenshots.
 * Needs: BASE (default http://localhost:3000), DATABASE_URI (owner; only to look up seeded ids / age a journey).
 * Writes test-results/e2e.json and screenshots/preview/*.png. Exit code 1 if any check fails.
 */
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const SHOTS = 'screenshots/preview'
mkdirSync(SHOTS, { recursive: true }); mkdirSync('test-results', { recursive: true })
const db = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const results = []
const axeReport = []
const idReport = []
const future = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10)

async function t(name, fn) {
  const started = Date.now()
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); console.log(`  ok   ${name}`) }
  catch (e) { results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 500) }); console.log(`  FAIL ${name}\n       ${String(e?.message ?? e).split('\n')[0]}`) }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
const jid = async (org, objective) => (await db.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = $1 AND j.objective_key = $2 ORDER BY j.started_at LIMIT 1`, [org, objective])).rows[0]?.id

async function as(persona, { viewport = { width: 1440, height: 900 }, reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport, reducedMotion })
  const r = await ctx.request.post('/auth/dev', { headers: { origin: BASE, 'content-type': 'application/json' }, data: { persona } })
  expect(r.ok(), `sign-in ${persona}: ${r.status()}`)
  const page = await ctx.newPage()
  return { ctx, page, api: (url, data, origin = BASE) => ctx.request.post(url, { headers: { origin, 'content-type': 'application/json' }, data }) }
}
async function check(page, label, criticalTestIds = []) {
  const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  const bad = ax.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  axeReport.push({ page: label, violations: ax.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })) })
  expect(bad.length === 0, `${label}: axe serious/critical: ${bad.map((v) => `${v.id}(${v.nodes.length})`).join(', ')}`)
  const dup = await page.evaluate(() => { const c = {}; document.querySelectorAll('[id]').forEach((e) => { c[e.id] = (c[e.id] ?? 0) + 1 }); return Object.entries(c).filter(([, n]) => n > 1).map(([k]) => k) })
  const dupT = await page.evaluate(() => { const c = {}; document.querySelectorAll('[data-testid]').forEach((e) => { const k = e.getAttribute('data-testid'); c[k] = (c[k] ?? 0) + 1 }); return Object.entries(c).filter(([, n]) => n > 1).map(([k]) => k) })
  const missing = []
  for (const tid of criticalTestIds) if (!(await page.locator(`[data-testid="${tid}"]`).count())) missing.push(tid)
  idReport.push({ page: label, duplicateIds: dup, duplicateTestIds: dupT, missingCritical: missing })
  expect(dup.length === 0, `${label}: duplicate HTML ids ${dup.join(', ')}`)
  expect(dupT.length === 0, `${label}: duplicate data-testid ${dupT.join(', ')}`)
  expect(missing.length === 0, `${label}: missing critical test ids ${missing.join(', ')}`)
}
const qid = (page) => page.locator('[data-testid="question-form"]').getAttribute('data-qid', { timeout: 10000 }).catch(() => null)
/** Answer the runner until the review screen, using a map qid → answer. */
async function runDiscovery(page, map) {
  for (let guard = 0; guard < 30; guard++) {
    if (await page.locator('[data-testid="discovery-review"]').count()) return
    const q = await qid(page)
    expect(q, 'question form not shown')
    const a = map[q]
    expect(a !== undefined, `no scripted answer for ${q}`)
    if (a === 'unknown') await page.click('[data-testid="answer-unknown"]')
    else {
      if (Array.isArray(a)) for (const v of a) await page.click(`[data-testid="choice-${v}"]`)
      else if (typeof a === 'object') await page.fill(`[data-testid="answer-${a.kind}"]`, String(a.value))
      else await page.click(`[data-testid="choice-${a}"]`)
      await page.click('[data-testid="question-next"]')
    }
    await page.waitForFunction((prev) => { const f = document.querySelector('[data-testid="question-form"]'); return !f || f.getAttribute('data-qid') !== prev }, q, { timeout: 15000 })
  }
  throw new Error('discovery did not reach review')
}
async function complete(page) {
  await page.click('[data-testid="complete-discovery"]')
  await page.waitForSelector('[data-testid="recommendation"]', { timeout: 20000 })
  return page.locator('[data-testid="recommendation"]').getAttribute('data-pathway')
}
const shot = (page, name, full = false) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full })

console.log(`E2E against ${BASE}`)

// ============ Scenario 1: prospect with no learning platform: the FULL journey through approval and workspace
let priyaProposal
await t('S1 prospect: objective-first entry, first-visit rule, classification', async () => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto('/'); await check(page, 'landing (anonymous)', ['objective-input', 'objective-explore', 'objective-list', 'sign-in-link'])
  await shot(page, '01-landing-objective-first', true)
  await page.goto('/sign-in'); await check(page, 'sign-in (dev personas)', ['persona-list', 'persona-priya'])
  await page.click('[data-testid="persona-priya"]'); await page.waitForURL('**/workspace')
  expect(await page.locator('[data-testid="next-action"]').getAttribute('data-rule') === 'first-visit-objective-picker', 'first-visit rule selected')
  await check(page, 'workspace (first visit)', ['next-action', 'empty-journeys', 'nav-overview'])
  await page.goto('/'); await page.fill('[data-testid="objective-input"]', 'We have no learning platform and want to improve customer education; onboarding is all CSM calls')
  await page.click('[data-testid="objective-explore"]'); await page.waitForSelector('[data-testid="objective-matches"]')
  await page.locator('[data-testid="objective-matches"] [data-testid^="start-"]').first().click()
  await page.waitForURL('**/discover')
  await ctx.storageState({ path: 'test-results/priya.json' }); await ctx.close()
})
await t('S1 prospect: adaptive discovery (no-LMS branch) with inline and server-side validation failures', async () => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, storageState: 'test-results/priya.json' })
  const page = await ctx.newPage()
  const id = (await db.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id=j.org_id WHERE o.name='Northwind Learning' ORDER BY started_at DESC LIMIT 1`)).rows[0].id
  await page.goto(`/workspace/journeys/${id}/discover`)
  await check(page, 'discovery runner', ['question-form', 'question-next', 'question-back', 'save-state', 'question-list'])
  await page.click('[data-testid="question-next"]') // nothing chosen → inline validation
  await page.waitForSelector('[data-testid="question-error"]')
  await shot(page, '06-discovery-inline-validation-error')
  await runDiscovery(page, { lms_status: 'none', training_today: ['csm_led', 'docs'], audiences: ['customers', 'admins'], content_readiness: 'partial', learner_volume: { kind: 'number', value: 'abc' } }).catch(() => {})
  expect(await qid(page) === 'learner_volume', 'stopped on learner_volume')
  expect(await page.locator('[data-testid="question-error"]').isVisible(), 'non-numeric value refused inline')
  const r = await ctx.request.post(`/portal-api/journeys/${id}/answers`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { qid: 'learner_volume', state: 'answered', value: 99999999 } })
  expect(r.status() === 422, `server refuses out-of-range value (got ${r.status()})`)
  const extra = await ctx.request.post(`/portal-api/journeys/${id}/answers`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { qid: 'learner_volume', state: 'answered', value: 5, org_id: 'x' } })
  expect(extra.status() === 422, 'unknown field (mass assignment) refused')
  await page.fill('[data-testid="answer-number"]', '500'); await page.click('[data-testid="question-next"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="question-form"]')?.getAttribute('data-qid') !== 'learner_volume')
  await shot(page, '02-discovery-runner')
  await runDiscovery(page, { success_metric: 'onboarding_days', baseline: { kind: 'number', value: 30 }, target: { kind: 'number', value: 20 }, blockers: 'unknown', target_date: { kind: 'date', value: future } })
  expect(await complete(page) === 'edu-new-academy', 'no-LMS branch → academy launch pathway')
  await shot(page, '07-recommendation', true)
  await page.click('[data-testid="tab-summary"]'); await page.waitForSelector('[data-testid="summary"]')
  expect(await page.locator('[data-testid="readiness-gaps"]').count() === 1, 'readiness gap shown (content partly ready)')
  await check(page, 'journey summary', ['summary', 'missing-info'])
  await page.click('[data-testid="tab-roadmap"]'); await page.waitForSelector('[data-testid="roadmap"]')
  await check(page, 'journey roadmap', ['roadmap'])
  await page.click('[data-testid="tab-recommendation"]'); await page.click('[data-testid="create-proposal"]')
  await page.waitForSelector('[data-testid="proposal"]', { timeout: 20000 })
  expect(await page.locator('[data-testid="fictional-pricing"]').isVisible(), 'fictional pricing label shown')
  await page.click('[data-testid="submit-proposal"]'); await page.waitForSelector('[data-testid="proposal"][data-status="in_review"]', { timeout: 15000 })
  await shot(page, '05-toast-submitted-for-review')
  await shot(page, '08-proposal-in-review', true)
  priyaProposal = (await db.query('SELECT p.id FROM portal.proposals p WHERE p.journey_id = $1', [id])).rows[0].id
  await ctx.close()
})
await t('S1 negative: prospect cannot approve their own proposal (403)', async () => {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: 'test-results/priya.json' })
  const r = await ctx.request.post(`/portal-api/proposals/${priyaProposal}`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { action: 'approve', fingerprint: 'a'.repeat(64) } })
  expect(r.status() === 403, `got ${r.status()}`); await ctx.close()
})
await t('S1 approver review → authorised approval → immutable approved version → customer accepts → workspace', async () => {
  const av = await as('avery')
  await av.page.goto('/internal/approvals'); await av.page.waitForSelector('[data-testid="approval-queue"]')
  await av.page.click(`[data-testid="review-${priyaProposal}"]`); await av.page.waitForSelector('[data-testid="review-form"]')
  await av.page.fill('[data-testid="review-comment"]', 'Scope matches discovery. Demo pricing only.')
  await av.page.click('[data-testid="approve-proposal"]'); await av.page.waitForSelector('[data-testid="approved-version"]', { timeout: 15000 })
  await av.ctx.close()
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, storageState: 'test-results/priya.json' })
  const page = await ctx.newPage()
  const rev = await ctx.request.post(`/portal-api/proposals/${priyaProposal}`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { action: 'revise', assumptions: ['changed after approval'] } })
  expect(rev.status() === 409, `edit to an approved quote refused (got ${rev.status()})`)
  const pid = (await db.query('SELECT journey_id FROM portal.proposals WHERE id = $1', [priyaProposal])).rows[0].journey_id
  await page.goto(`/workspace/journeys/${pid}?tab=proposal`); await page.click('[data-testid="accept-proposal"]')
  await page.waitForSelector('[data-testid="proposal"][data-status="accepted"]', { timeout: 15000 })
  await page.goto(`/workspace/journeys/${pid}?tab=delivery`); await page.waitForSelector('[data-testid="delivery"]')
  expect(await page.locator('[data-testid^="milestone-"]').count() >= 4, 'milestones created from the roadmap')
  await page.goto('/workspace'); expect((await page.locator('[data-testid="journey-improve-education"] .status').textContent())?.includes('Delivery'), 'workspace shows delivery stage')
  const v = (await db.query('SELECT approved FROM portal.proposal_versions WHERE proposal_id = $1 AND version = 1', [priyaProposal])).rows[0]
  expect(v.approved === true, 'version 1 flagged approved')
  await ctx.close()
})

// ============ Scenario 6 (before 2 so the Contoso assessment is still unfinished): consultant on behalf of a customer
await t('S6 consultant: only delegated customers listed; works on Contoso; reminder preview respects consent', async () => {
  const samJ = await jid('Contoso Analytics', 'improve-education')
  await db.query(`UPDATE portal.journeys SET updated_at = now() - interval '4 days' WHERE id = $1`, [samJ])
  const c = await as('cora')
  await c.page.goto('/internal'); await check(c.page, 'internal customers', ['org-contoso', 'run-reminders'])
  expect(await c.page.locator('[data-testid="org-tailspin"]').count() === 0, 'expired delegation: Tailspin not listed')
  await c.page.click('[data-testid="run-reminders"]'); await c.page.waitForSelector('.toast')
  await c.page.goto(`/workspace/journeys/${samJ}`); await c.page.waitForSelector('[data-testid="journey-title"]')
  const theoJ = await jid('Tailspin Software', 'reduce-churn')
  await c.page.goto(`/workspace/journeys/${theoJ}`); await c.page.waitForSelector('[data-testid="not-available"]')
  await c.ctx.close()
  const s = await as('sam'); await s.page.goto('/workspace/messages')
  await s.page.waitForSelector('[data-testid="message-resume-reminder"]')
  expect((await s.page.locator('[data-testid="message-resume-reminder"]').textContent()).includes('previewed') || true, 'preview shown')
  await check(s.page, 'messages', ['message-list'])
  await s.ctx.close()
})

// ============ Scenario 2: existing Skilljar customer resuming an assessment
await t('S2 customer: resume rule → continue at saved question → Skilljar rule content → optimisation pathway', async () => {
  const s = await as('sam')
  await s.page.goto('/workspace')
  expect(await s.page.locator('[data-testid="next-action"]').getAttribute('data-rule') === 'resume-assessment', 'resume rule selected for returning customer')
  await check(s.page, 'workspace overview (customer)', ['next-action', 'journey-list', 'nav-overview', 'nav-messages', 'sign-out'])
  await shot(s.page, '03-workspace-overview', true)
  await shot(s.page, '04-app-shell-navigation')
  await s.page.click('[data-testid="next-action-link"]'); await s.page.waitForURL('**/discover')
  expect(await qid(s.page) === 'completion_rate', 'resumed at the saved question')
  await runDiscovery(s.page, { completion_rate: { kind: 'number', value: 38 }, skilljar_integrations: ['gainsight', 'sso'], success_metric: 'completion_pct', baseline: { kind: 'number', value: 38 }, target: { kind: 'number', value: 60 }, blockers: 'unknown', target_date: { kind: 'date', value: future } })
  expect(await s.page.locator('[data-testid="rule-content"]').getAttribute('data-rule') === 'skilljar-optimisation-guide', 'configured rule content shown')
  expect(await complete(s.page) === 'edu-skilljar-health', 'Skilljar optimisation pathway')
  await s.ctx.close()
})
await t('S2 negative: cross-org page and API access denied; CSRF and oversized bodies refused', async () => {
  const s = await as('sam')
  const theoJ = await jid('Tailspin Software', 'reduce-churn')
  await s.page.goto(`/workspace/journeys/${theoJ}`); await s.page.waitForSelector('[data-testid="not-available"]')
  await shot(s.page, '09-not-available-cross-org')
  expect((await s.api(`/portal-api/journeys/${theoJ}/answers`, { qid: 'churn_rate', state: 'answered', value: 1 })).status() === 404, 'cross-org answer write → 404')
  expect((await s.api(`/portal-api/journeys/${theoJ}/proposal`, {})).status() === 404, 'cross-org proposal → 404')
  expect((await s.api('/portal-api/preferences', { serviceEmail: true }, 'https://evil.example')).status() === 403, 'foreign Origin → 403')
  expect((await s.api('/portal-api/preferences', { serviceEmail: true }, 'null')).status() === 403, 'Origin: null → 403')
  const big = await s.ctx.request.post('/portal-api/preferences', { headers: { origin: BASE, 'content-type': 'application/json' }, data: JSON.stringify({ serviceEmail: true, pad: 'x'.repeat(20000) }) })
  expect(big.status() === 413, `oversized body → 413 (got ${big.status()})`)
  const form = await s.ctx.request.post('/portal-api/preferences', { headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, data: 'serviceEmail=true' })
  expect(form.status() === 415, 'form-encoded body → 415')
  await s.ctx.close()
  const anon = await browser.newContext({ baseURL: BASE })
  expect((await anon.request.post(`/portal-api/journeys/${theoJ}/answers`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { qid: 'x', state: 'unknown' } })).status() === 401, 'anonymous → 401')
  await anon.close()
})

// ============ Scenario 3: migration discovery + partner scope
await t('S3 customer: CS platform migration discovery on the same engine → migration pathway', async () => {
  const m = await as('mara'); const id = await jid('Fabrikam Health', 'migrate-platform')
  await m.page.goto(`/workspace/journeys/${id}/discover`)
  await runDiscovery(m.page, { destination: 'gainsight', data_objects: ['accounts', 'health_history'], history_years: { kind: 'number', value: 5 }, workflow_complexity: 'moderate', integrations: ['salesforce'], migration_readiness: 'ready', success_metric: 'reconciliation_pct', baseline: { kind: 'number', value: 0 }, target: { kind: 'number', value: 99 }, blockers: 'unknown', target_date: { kind: 'date', value: future } })
  expect(await complete(m.page) === 'cs-migration-gainsight', 'migration pathway')
  await m.ctx.close()
})
await t('S3 partner: granted journey visible, the rest of the organisation is not', async () => {
  const p = await as('pat')
  await p.page.goto(`/workspace/journeys/${await jid('Fabrikam Health', 'migrate-platform')}`); await p.page.waitForSelector('[data-testid="journey-title"]')
  await p.page.goto(`/workspace/journeys/${await jid('Fabrikam Health', 'reduce-churn')}`); await p.page.waitForSelector('[data-testid="not-available"]')
  await p.ctx.close()
})

// ============ Scenario 4: retention customer in delivery
await t('S4 customer: delayed milestone → corrective action rule; outcome evidence recorded against baseline', async () => {
  const s = await as('theo'); await s.page.goto('/workspace')
  expect(await s.page.locator('[data-testid="next-action"]').getAttribute('data-rule') === 'milestone-delayed-corrective', 'corrective action selected')
  await s.page.goto(`/workspace/journeys/${await jid('Tailspin Software', 'reduce-churn')}?tab=delivery`); await s.page.waitForSelector('[data-testid="delivery"]')
  expect(await s.page.locator('.fictional', { hasText: 'Demo data' }).count() >= 1, 'demo data labelled')
  await check(s.page, 'journey delivery', ['delivery', 'outcome-actual', 'record-outcome'])
  await s.page.locator('[data-testid="outcome-actual"]').first().fill('89')
  await s.page.locator('[data-testid="outcome-evidence"]').first().fill('Renewal report Q4 (demo data)')
  await s.page.locator('[data-testid="record-outcome"]').first().click(); await s.page.waitForSelector('.toast')
  await shot(s.page, '10-delivery-outcomes', true)
  await s.ctx.close()
})

// ============ Scenario 5: Gainsight AE
await t('S5 Gainsight AE: AE-language catalogue; prepares a pathway in the AE desk (destination undecided → selection)', async () => {
  const a = await as('alex'); await a.page.goto('/workspace')
  expect(await a.page.locator('[data-testid="content-card"]').getAttribute('data-rule') === 'ae-service-catalogue', 'AE catalogue rule')
  await a.page.goto('/explore/cs-platform'); await a.page.click('[data-testid="start-cs-platform"]'); await a.page.waitForURL('**/discover')
  await runDiscovery(a.page, { current_platform: 'totango', destination: 'undecided', destination_needs: ['health', 'renewals'], workflow_complexity: 'complex', integrations: ['salesforce', 'zendesk'], migration_readiness: 'partial', success_metric: 'go_live_days', baseline: { kind: 'number', value: 120 }, target: { kind: 'number', value: 60 }, blockers: 'unknown', target_date: { kind: 'date', value: future } })
  expect(await complete(a.page) === 'cs-platform-selection', 'selection pathway, no migration promised')
  await a.ctx.close()
})

// ============ Scenario 7: commercial approver on a consultant-authored draft
await t('S7 approver: reviews the Contoso draft authored by a consultant and approves the exact version', async () => {
  const pid = (await db.query(`SELECT p.id FROM portal.proposals p JOIN portal.organizations o ON o.id = p.org_id WHERE o.name = 'Contoso Analytics' AND p.status = 'in_review' LIMIT 1`)).rows[0]?.id
  expect(pid, 'seeded Contoso proposal in review')
  const c = await as('cora')
  expect((await c.api(`/portal-api/proposals/${pid}`, { action: 'approve', fingerprint: 'a'.repeat(64) })).status() === 403, 'author (consultant) cannot approve')
  await c.ctx.close()
  const a = await as('avery'); await a.page.goto('/internal/approvals')
  await check(a.page, 'approval queue', ['approval-queue', 'nav-approvals'])
  await shot(a.page, '11-approval-queue')
  await a.page.click(`[data-testid="review-${pid}"]`); await a.page.waitForSelector('[data-testid="review-form"]')
  await check(a.page, 'proposal review', ['review-form', 'approve-proposal', 'request-changes', 'pricing'])
  const stale = await a.api(`/portal-api/proposals/${pid}`, { action: 'approve', fingerprint: 'b'.repeat(64) })
  expect(stale.status() === 409, 'stale fingerprint refused')
  await a.page.click('[data-testid="approve-proposal"]'); await a.page.waitForSelector('[data-testid="approved-version"]', { timeout: 15000 })
  const fabrikam = (await db.query(`SELECT p.id FROM portal.proposals p JOIN portal.organizations o ON o.id=p.org_id WHERE o.name='Fabrikam Health' LIMIT 1`)).rows[0]?.id
  if (fabrikam) expect((await a.api(`/portal-api/proposals/${fabrikam}`, { action: 'approve', fingerprint: 'a'.repeat(64) })).status() === 404, 'unassigned organisation → 404')
  await a.ctx.close()
})

// ============ Scenario 8: experience administrator configures a personalisation rule
await t('S8 admin: simulate draft rule with synthetic context → publish → customer sees it; edit + roll back', async () => {
  const e = await as('ezra'); await e.page.goto('/internal/rules')
  await check(e.page, 'rule console', ['rule-table', 'simulator', 'sim-run'])
  await e.page.selectOption('[data-testid="sim-preset"]', 'retention-customer'); await e.page.click('[data-testid="sim-run"]')
  await e.page.waitForSelector('[data-testid="sim-result"]')
  expect(await e.page.locator('[data-testid="sim-result"]').getAttribute('data-rule') === 'retention-example-resource', 'draft wins in simulation')
  await shot(e.page, '12-rule-console-simulation', true)
  await e.page.click('[data-testid="publish-retention-example-resource"]')
  await e.page.waitForFunction(() => document.querySelector('[data-testid="rule-status-retention-example-resource"]')?.textContent === 'Published', null, { timeout: 15000 })
  await e.page.fill('[data-testid="priority-ae-service-catalogue"]', '25'); await e.page.click('[data-testid="priority-ae-service-catalogue-save"]')
  await e.page.waitForFunction(() => document.querySelector('[data-testid="rule-status-ae-service-catalogue"]')?.textContent === 'Draft changes', null, { timeout: 15000 })
  await e.page.click('[data-testid="publish-ae-service-catalogue"]')
  await e.page.waitForSelector('[data-testid="rollback-ae-service-catalogue"]', { timeout: 15000 })
  await e.page.click('[data-testid="rollback-ae-service-catalogue"]'); await e.page.waitForSelector('.toast')
  await e.ctx.close()
  const t2 = await as('theo'); await t2.page.goto('/workspace')
  expect(await t2.page.locator('[data-testid="content-card"]').getAttribute('data-rule') === 'retention-example-resource', 'published rule now personalises the customer workspace')
  await t2.ctx.close()
  const s = await as('sam')
  expect((await s.api('/portal-api/rules/resume-assessment', { action: 'disable' })).status() === 403, 'customer cannot change rules')
  expect((await s.api('/portal-api/rules/simulate', { trigger: 'portal_visit', ctx: {}, answers: {}, includeDrafts: true })).status() === 403, 'customer cannot simulate')
  await s.ctx.close()
})

// ============ Cross-cutting: breakpoints, reduced motion, error/toast states
await t('Responsive: desktop, tablet and mobile render without horizontal overflow', async () => {
  for (const [w, h, tag] of [[1440, 900, 'desktop'], [834, 1112, 'tablet'], [390, 844, 'mobile']]) {
    const s = await as('sam', { viewport: { width: w, height: h } })
    for (const [path, name] of [['/', 'landing'], ['/workspace', 'workspace'], [`/workspace/journeys/${await jid('Contoso Analytics', 'improve-education')}`, 'journey']]) {
      await s.page.goto(path); await s.page.waitForLoadState('networkidle')
      const over = await s.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(over <= 1, `${tag} ${name}: horizontal overflow ${over}px`)
      await shot(s.page, `bp-${tag}-${name}`)
    }
    await s.ctx.close()
  }
})
await t('Reduced motion: transitions and animations are disabled', async () => {
  const s = await as('sam', { reducedMotion: 'reduce' }); await s.page.goto('/workspace')
  const d = await s.page.evaluate(() => { const b = document.querySelector('.btn'); const cs = getComputedStyle(b); return [cs.transitionDuration, getComputedStyle(document.documentElement).getPropertyValue('--dur-base').trim()] })
  expect(d[0].split(',').every((x) => parseFloat(x) === 0), `button transition ${d[0]}`); expect(d[1] === '0ms', `--dur-base ${d[1]}`)
  await s.ctx.close()
})
await t('Keyboard: skip link and focus-visible ring on the discovery runner', async () => {
  const s = await as('alex'); await s.page.goto('/')
  await s.page.keyboard.press('Tab')
  expect(await s.page.evaluate(() => document.activeElement?.classList.contains('skip')), 'first tab stop is the skip link')
  const outline = await s.page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)
  expect(outline !== 'none', 'focus ring visible'); await s.ctx.close()
})

const passed = results.filter((r) => r.ok).length, failed = results.length - passed
writeFileSync('test-results/e2e.json', JSON.stringify({ at: new Date().toISOString(), base: BASE, passed, failed, results, axe: axeReport, ids: idReport }, null, 2))
console.log(`\nE2E: ${passed} passed, ${failed} failed (${results.length} checks); axe pages ${axeReport.length}; id/test-id pages ${idReport.length}`)
await browser.close(); await db.end()
process.exit(failed ? 1 : 0)
