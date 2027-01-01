/**
 * M11 end-to-end suite (Chromium): conversational discovery (education, migration, retention, form/conversation switch),
 * outcome verification, the engagement-to-outcome evidence chain and the assigned-actions view.
 * Same harness rules as e2e-m10.mjs: every test that runs is listed in the result file; nothing is skipped silently.
 * Needs a fresh seed, the dev-persona build on BASE (default http://localhost:3000) and DATABASE_URI (owner, read-only use
 * except where a test says so). Writes test-results/e2e-m11-<browser>.json and screenshots/m11/<browser>/*.png.
 */
import { chromium, firefox, webkit } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const BROWSER = process.env.E2E_BROWSER ?? 'chromium'
const SHOTS = `screenshots/m11/${BROWSER}`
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
const count = async (sql, p) => (await db.query(sql, p)).rows[0].n
async function as(persona, { viewport = { width: 1440, height: 900 } } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport })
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
const shot = async (page, name, full = false) => { if (full) await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full, animations: 'disabled' }) }

// ---------------------------------------------------------------- conversation helpers
const chatQid = (page) => page.locator('[data-testid="chat"]').getAttribute('data-qid')
const chatTurn = async (page) => Number(await page.locator('[data-testid="chat"]').getAttribute('data-turn'))
/** Type a reply and wait until the conversation has handled it (data-turn moves on). */
async function say(page, text) {
  const n = await chatTurn(page)
  await page.fill('[data-testid="chat-input"]', text)
  await page.press('[data-testid="chat-input"]', 'Enter')
  await page.waitForFunction((k) => Number(document.querySelector('[data-testid="chat"]')?.getAttribute('data-turn')) > k, n, { timeout: 15000 })
}
/** Click a clarification button (confirm / pick / value) and wait for the save. */
async function pick(page, testId) {
  const n = await chatTurn(page)
  await page.click(`[data-testid="${testId}"]`)
  await page.waitForFunction((k) => Number(document.querySelector('[data-testid="chat"]')?.getAttribute('data-turn')) > k, n, { timeout: 15000 })
}
/** Answer the current question with `text`, asserting which question it was and (optionally) that it was saved as asked. */
async function answer(page, qid, text) {
  expect(await chatQid(page) === qid, `expected question ${qid}, conversation is at ${await chatQid(page)}`)
  await say(page, text)
  const after = await chatQid(page)
  const clarify = await page.locator('[data-testid="chat-clarify"]').count()
  const err = await page.locator('[data-tone="error"]').count()
  expect(after !== qid && !clarify && !err, `${qid}: "${text}" was not taken as an answer (now at ${after}, clarify ${clarify}, error ${err}: ${err ? await page.locator('[data-tone="error"]').last().textContent() : ''})`)
}
const savedAnswer = async (journeyId, qid) => (await db.query('SELECT state, value, revision FROM portal.answers WHERE journey_id = $1 AND qid = $2', [journeyId, qid])).rows[0]
async function completeInChat(page, journeyId, pathway) {
  await page.waitForSelector('[data-testid="chat-review"]')
  expect(await page.locator('[data-testid="chat-complete"]').isEnabled(), 'complete is enabled once every required question is answered')
  await page.click('[data-testid="chat-complete"]')
  await page.waitForURL(new RegExp(`/workspace/journeys/${journeyId}\\?tab=recommendation`), { timeout: 20000 })
  await page.waitForSelector('[data-testid="recommendation"]')
  const got = await page.locator('[data-testid="recommendation"]').getAttribute('data-pathway')
  expect(got === pathway, `recommendation pathway ${got} (want ${pathway}): the same engine as the form`)
  const stage = (await db.query('SELECT stage FROM portal.journeys WHERE id = $1', [journeyId])).rows[0].stage
  expect(stage === 'recommend', `journey stage after completion ${stage}`)
}

console.log(`E2E M11 against ${BASE} in ${BROWSER}`)

// ============ Item 1: conversational discovery
await t('Conversation (education): entry from the ask box, objective confirmed, ambiguity asks to pick and confirm, validation, completion → same recommendation engine', async () => {
  const s = await as('priya')
  const org = (await db.query(`SELECT id FROM portal.organizations WHERE name = 'Northwind Learning'`)).rows[0].id
  const before = await count('SELECT count(*)::int n FROM portal.journeys WHERE org_id = $1', [org])
  await s.page.goto('/'); await s.page.fill('[data-testid="objective-input"]', 'We want to launch a customer academy for training')
  await s.page.click('[data-testid="ask-chat"]')
  await s.page.waitForURL(/\/workspace\/chat\?text=/)
  await s.page.waitForSelector('[data-testid="chat-start-reply"]')
  expect(await s.page.locator('[data-testid="chat-start-reply"]').getAttribute('data-kind') === 'confirm', 'one clear starting point is confirmed, not started silently')
  expect(await count('SELECT count(*)::int n FROM portal.journeys WHERE org_id = $1', [org]) === before, 'nothing stored before the person chooses')
  await axe(s.page, 'chat start')
  await s.page.click('[data-testid="chat-objective-improve-education"]')
  await s.page.waitForURL(/\/discover\?mode=chat$/); await s.page.waitForSelector('[data-testid="chat-current"]')
  const id = s.page.url().match(/journeys\/([0-9a-f-]{36})\//)[1]
  expect(await count('SELECT count(*)::int n FROM portal.journeys WHERE org_id = $1', [org]) === before + 1, 'exactly one journey created')
  expect((await db.query('SELECT objective_text FROM portal.journeys WHERE id = $1', [id])).rows[0].objective_text === 'We want to launch a customer academy for training', 'the typed objective is kept on the journey')
  expect(await s.page.locator('[data-testid="mode-chat"]').getAttribute('aria-current') === 'page', 'mode switch shows Conversation')
  // Ambiguous: "yes" fits two options → pick; then "no" matches one option only partly → confirm.
  await say(s.page, 'yes')
  expect(await s.page.locator('[data-testid="chat-clarify"]').getAttribute('data-kind') === 'choose', '"yes" asks to pick')
  expect(await s.page.locator('[data-testid="chat-pick-skilljar"]').count() === 1 && await s.page.locator('[data-testid="chat-pick-other"]').count() === 1 && await s.page.locator('[data-testid="chat-pick-none"]').count() === 0, 'only the two "yes" options are offered')
  expect(!(await savedAnswer(id, 'lms_status')), 'nothing saved while ambiguous')
  await say(s.page, 'no')
  expect(await s.page.locator('[data-testid="chat-clarify"]').getAttribute('data-kind') === 'confirm', '"no" asks to confirm')
  await axe(s.page, 'chat clarify')
  await shot(s.page, 'chat-confirm', true)
  await pick(s.page, 'chat-confirm-yes')
  expect((await savedAnswer(id, 'lms_status'))?.value === 'none', 'confirmed answer saved through the same endpoint')
  await answer(s.page, 'training_today', 'Live webinars and knowledge base articles')
  expect(JSON.stringify((await savedAnswer(id, 'training_today')).value) === '["webinars","docs"]', 'multi-choice answer read from free text')
  await answer(s.page, 'audiences', 'Customer end users, Customer admins')
  await answer(s.page, 'content_readiness', 'Some exists, needs rework')
  await say(s.page, 'lots of them')
  expect(await chatQid(s.page) === 'learner_volume' && (await s.page.locator('[data-tone="error"]').last().textContent()).includes('Enter a number'), 'invalid number refused with the form’s message')
  await answer(s.page, 'learner_volume', 'about 1,200 a year')
  expect(Number((await savedAnswer(id, 'learner_volume')).value) === 1200, 'number read as 1200')
  await answer(s.page, 'success_metric', 'Days to complete onboarding')
  await answer(s.page, 'baseline', '30')
  await answer(s.page, 'target', '20')
  await answer(s.page, 'blockers', 'Team bandwidth')
  await answer(s.page, 'target_date', "I don't know")
  expect((await savedAnswer(id, 'target_date')).state === 'unknown', '"I don’t know" saves an unknown answer')
  await axe(s.page, 'chat review')
  await shot(s.page, 'chat-education-review', true)
  await completeInChat(s.page, id, 'edu-new-academy')
  await s.ctx.close()
})

await t('Conversation (migration): resumes a journey started in the form, shows the earlier answer, branches on the destination, completes to the migration pathway', async () => {
  const id = await jid('Fabrikam Health', 'migrate-platform')
  const s = await as('mara')
  await s.page.goto(`/workspace/journeys/${id}/discover?mode=chat`); await s.page.waitForSelector('[data-testid="chat-current"]')
  expect((await s.page.locator('[data-testid="chat-answered-current_platform"]').textContent()).includes('ChurnZero'), 'earlier form answer shown in the conversation')
  await answer(s.page, 'destination', 'gainsight')
  await answer(s.page, 'data_objects', 'Accounts and hierarchy, contacts and health score history')
  expect(JSON.stringify((await savedAnswer(id, 'data_objects')).value) === '["accounts","contacts","health_history"]', 'labels containing "and" are kept whole')
  await answer(s.page, 'history_years', '3 years')
  await answer(s.page, 'workflow_complexity', '10 to 50 rules')
  await answer(s.page, 'integrations', 'Salesforce and Zendesk')
  await answer(s.page, 'migration_readiness', 'Yes, with time allocated')
  await answer(s.page, 'success_metric', 'Records reconciled after cut-over (%)')
  await answer(s.page, 'baseline', '92')
  await answer(s.page, 'target', '99.5')
  await answer(s.page, 'blockers', 'not sure')
  await answer(s.page, 'target_date', '2099-06-30')
  expect(await s.page.locator('[data-testid="chat-answered-destination_needs"]').count() === 0, 'the comparison branch (destination undecided) stays hidden, as in the form')
  await completeInChat(s.page, id, 'cs-migration-gainsight')
  await s.ctx.close()
})

await t('Conversation (retention): objective confirmed, partial match confirmed by typing yes, several numbers and a two-way date asked back, completes to health scoring', async () => {
  const s = await as('sam')
  await s.page.goto('/workspace/chat'); await s.page.fill('[data-testid="chat-objective-input"]', 'We need to reduce churn before renewal')
  await s.page.press('[data-testid="chat-objective-input"]', 'Enter')
  await s.page.waitForSelector('[data-testid="chat-start-reply"][data-kind="confirm"]')
  await s.page.click('[data-testid="chat-objective-reduce-churn"]')
  await s.page.waitForURL(/\/discover\?mode=chat$/); await s.page.waitForSelector('[data-testid="chat-current"]')
  const id = s.page.url().match(/journeys\/([0-9a-f-]{36})\//)[1]
  await answer(s.page, 'churn_rate', 'roughly 14%')
  await answer(s.page, 'segments', 'Mid-market')
  await say(s.page, 'in the CRM')
  expect(await s.page.locator('[data-testid="chat-clarify"]').getAttribute('data-kind') === 'confirm', 'a partial match is confirmed')
  await say(s.page, 'yes')
  expect((await savedAnswer(id, 'visibility')).value === 'spreadsheets', 'typed "yes" confirmed it')
  await answer(s.page, 'adoption_signals', 'Product usage events and support tickets')
  await answer(s.page, 'evidence_readiness', 'Partly')
  await answer(s.page, 'improvement', 'Earlier risk alerts')
  await answer(s.page, 'success_metric', 'Gross revenue retention (%)')
  await answer(s.page, 'baseline', '86')
  await say(s.page, '91 or 92')
  expect(await s.page.locator('[data-testid="chat-clarify"]').getAttribute('data-kind') === 'choose_value', 'two numbers: asked which')
  await pick(s.page, 'chat-value-0')
  expect(Number((await savedAnswer(id, 'target')).value) === 91, 'picked number saved')
  await answer(s.page, 'blockers', 'Budget not confirmed')
  await say(s.page, '04/03/2099')
  expect(await s.page.locator('[data-testid="chat-clarify"]').getAttribute('data-kind') === 'choose_value', 'a day/month date is asked back')
  await pick(s.page, 'chat-value-0')
  expect((await savedAnswer(id, 'target_date')).value === '2099-03-04', 'day-first reading saved')
  await completeInChat(s.page, id, 'retention-health')
  await s.ctx.close()
})

await t('Conversation (switch mode): form → conversation → form on one journey: no duplicate assessment, no lost answer, a change is a new revision', async () => {
  const id = await jid('Contoso Analytics', 'improve-education')
  const org = (await db.query(`SELECT org_id FROM portal.journeys WHERE id = $1`, [id])).rows[0].org_id
  const journeys0 = await count('SELECT count(*)::int n FROM portal.journeys WHERE org_id = $1', [org])
  const s = await as('sam')
  await s.page.goto(`/workspace/journeys/${id}/discover`); await s.page.waitForSelector('[data-testid="question-form"][data-qid="completion_rate"]')
  await s.page.fill('[data-testid="answer-number"]', '40'); await s.page.click('[data-testid="question-next"]')
  await s.page.waitForSelector('[data-testid="question-form"][data-qid="skilljar_integrations"]')
  await s.page.click('[data-testid="mode-chat"]'); await s.page.waitForURL(/mode=chat/); await s.page.waitForSelector('[data-testid="chat-current"]')
  expect((await s.page.locator('[data-testid="chat-answered-completion_rate"]').textContent()).includes('40'), 'form answer shown in the conversation')
  await answer(s.page, 'skilljar_integrations', 'Gainsight CS and Salesforce')
  // Revise an earlier answer from the conversation.
  await s.page.click('[data-testid="chat-change-completion_rate"]'); await s.page.waitForSelector('[data-testid="chat-current"][data-qid="completion_rate"]')
  await answer(s.page, 'completion_rate', '45')
  await axe(s.page, 'chat switch')
  await shot(s.page, 'chat-switch', true)
  await s.page.click('[data-testid="mode-form"]'); await s.page.waitForURL((u) => !u.search.includes('mode=chat')); await s.page.waitForSelector('[data-testid="question-form"]')
  expect(await s.page.locator(`[data-testid="question-list"] li[data-state="answered"], [data-testid="question-list"] li[data-state="current"]`).count() >= 4, "form lists the answers given in the conversation")
  await s.page.click('[data-testid="jump-skilljar_integrations"]'); await s.page.waitForSelector('[data-testid="question-form"][data-qid="skilljar_integrations"]')
  expect(await s.page.locator('[data-testid="choice-gainsight"] input').isChecked() && await s.page.locator('[data-testid="choice-salesforce"] input').isChecked(), 'conversation answer is pre-filled in the form')
  expect(await count('SELECT count(*)::int n FROM portal.journeys WHERE org_id = $1', [org]) === journeys0, 'no duplicate assessment')
  expect(await count('SELECT count(*)::int n FROM portal.answers WHERE journey_id = $1', [id]) === 4, 'four answers on the one journey (2 seeded + 2 new)')
  const rc = await savedAnswer(id, 'completion_rate')
  expect(Number(rc.value) === 45 && rc.revision === 2, `the change is revision 2 (got ${rc.revision}, value ${rc.value})`)
  expect(await count(`SELECT count(*)::int n FROM portal.answer_revisions WHERE journey_id = $1 AND qid = 'completion_rate'`, [id]) === 2, 'both revisions kept')
  await s.ctx.close()
})

// ============ Item 2: outcome verification
const outcomeOf = async (journeyId, like) => (await db.query(`SELECT id FROM portal.outcomes WHERE journey_id = $1 AND metric LIKE $2`, [journeyId, like])).rows[0]?.id
const vstate = (page, oc) => page.locator(`[data-testid="outcome-readings-${oc}"]`).getAttribute('data-state')
async function deliveryTab(page, journeyId) { await page.goto(`/workspace/journeys/${journeyId}?tab=delivery`); await page.waitForSelector('[data-testid="delivery"]') }
async function clickAndRefresh(page, testId, oc, wantState) {
  await page.click(`[data-testid="${testId}"]`)
  await page.waitForFunction(([id, st]) => document.querySelector(`[data-testid="outcome-readings-${id}"]`)?.getAttribute('data-state') === st, [oc, wantState], { timeout: 15000 })
}
await t('Outcome verification: seeded history (returned v1, pending v2), self-reported vs verified readings, lower-is-better shown, customer cannot verify', async () => {
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const grr = await outcomeOf(tj, 'Gross revenue retention'), hrs = await outcomeOf(tj, 'Hours on manual%')
  const s = await as('theo'); await deliveryTab(s.page, tj)
  expect(await vstate(s.page, grr) === 'verification_pending', 'GRR pending verification')
  expect((await s.page.locator(`[data-testid="outcome-verification-status-${grr}"]`).textContent()) === 'Verification pending', 'status label')
  expect((await s.page.locator(`[data-testid="outcome-self-reported-${grr}"]`).textContent()).includes('88.5%'), 'self-reported value is the latest version')
  expect((await s.page.locator(`[data-testid="outcome-verified-${grr}"]`).textContent()).includes('Not verified yet'), 'nothing verified yet')
  await s.page.click(`[data-testid="outcome-history-${grr}"] summary`)
  expect(await s.page.locator(`[data-testid="outcome-v1-${grr}"] [data-decision="returned"]`).count() === 1, 'v1 return kept in the history with its reason')
  expect(await s.page.locator(`[data-testid="outcome-review-${grr}"]`).count() === 0, 'the customer gets no verify controls')
  expect(await s.page.locator(`[data-testid="outcome-readings-${hrs}"]`).getAttribute('data-direction') === 'decrease' && (await s.page.locator(`[data-testid="outcome-readings-${hrs}"]`).textContent()).includes('Lower is better'), 'lower-is-better metric labelled')
  expect(await s.page.locator(`[data-testid="outcome-verified-${hrs}"]`).getAttribute('data-achievement') === 'exceeded', '6 h against an 8 h target: exceeded (lower is better)')
  const api = await s.api(`/portal-api/outcomes/${grr}/verification`, { action: 'verify' })
  expect(api.status() === 403, `customer verify via API → ${api.status()}`)
  await axe(s.page, 'delivery outcome verification (customer)')
  await shot(s.page, 'outcome-verification-customer', true)
  await s.ctx.close()
})

await t('Outcome verification: approver verifies the pending result; outcome.verified event; partner and outsider cannot (404)', async () => {
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const grr = await outcomeOf(tj, 'Gross revenue retention')
  for (const who of ['pat', 'priya', 'cora']) { const o = await as(who); const r = await o.api(`/portal-api/outcomes/${grr}/verification`, { action: 'verify' }); expect(r.status() === 404, `${who} → ${r.status()} (want 404)`); await o.ctx.close() }
  const s = await as('avery'); await deliveryTab(s.page, tj)
  await s.page.waitForSelector(`[data-testid="outcome-review-${grr}"]`)
  await axe(s.page, 'delivery outcome verification (approver)')
  await shot(s.page, 'outcome-verification-approver', true)
  await clickAndRefresh(s.page, `outcome-verify-btn-${grr}`, grr, 'verified')
  expect((await s.page.locator(`[data-testid="outcome-verified-${grr}"]`).textContent()).includes('88.5%'), 'verified reading shown')
  expect(await s.page.locator(`[data-testid="outcome-verified-${grr}"]`).getAttribute('data-achievement') === 'not_achieved', '88.5 % against 91 %: not at target yet')
  expect(await count(`SELECT count(*)::int n FROM portal.journey_events WHERE event = 'outcome.verified' AND data->>'outcome' = $1`, [grr]) === 1, 'one outcome.verified event')
  await s.ctx.close()
})

await t('Outcome verification: full cycle in the UI: record → evidence → request → return (reason required) → revise → verify; history kept; achieved vs exceeded', async () => {
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const oc = await outcomeOf(tj, 'Days of warning%')
  const th = await as('theo'); await deliveryTab(th.page, tj)
  expect(await vstate(th.page, oc) === 'target_set', 'starts at target set')
  await th.page.fill(`[data-testid="outcome-actual-${oc}"]`, '35'); await th.page.fill(`[data-testid="outcome-evidence-${oc}"]`, 'Risk alert log (demo data)')
  await clickAndRefresh(th.page, `record-outcome-${oc}`, oc, 'result_recorded')
  await th.page.fill(`[data-testid="outcome-reference-${oc}"]`, 'Alert log export, eight weeks (demo data)')
  await clickAndRefresh(th.page, `outcome-submit-evidence-${oc}`, oc, 'evidence_submitted')
  await clickAndRefresh(th.page, `outcome-request-verification-${oc}`, oc, 'verification_pending')
  const av = await as('avery'); await deliveryTab(av.page, tj)
  await av.page.click(`[data-testid="outcome-return-btn-${oc}"]`); await av.page.waitForSelector('.toast.err')
  expect(await vstate(av.page, oc) === 'verification_pending', 'a return without a reason is refused')
  await av.page.fill(`[data-testid="outcome-reason-${oc}"]`, 'The log counts test alerts; exclude them and resubmit.')
  await clickAndRefresh(av.page, `outcome-return-btn-${oc}`, oc, 'returned')
  await deliveryTab(th.page, tj)
  expect((await th.page.locator(`[data-testid="outcome-returned-${oc}"]`).textContent()).includes('exclude them'), 'the customer sees why it was returned')
  await th.page.fill(`[data-testid="outcome-actual-${oc}"]`, '30'); await th.page.fill(`[data-testid="outcome-evidence-${oc}"]`, 'Risk alert log without test alerts (demo data)')
  await clickAndRefresh(th.page, `record-outcome-${oc}`, oc, 'result_recorded')
  await th.page.fill(`[data-testid="outcome-reference-${oc}"]`, 'Filtered alert log export (demo data)')
  await clickAndRefresh(th.page, `outcome-submit-evidence-${oc}`, oc, 'evidence_submitted')
  await clickAndRefresh(th.page, `outcome-request-verification-${oc}`, oc, 'verification_pending')
  await deliveryTab(av.page, tj)
  await clickAndRefresh(av.page, `outcome-verify-btn-${oc}`, oc, 'verified')
  expect(await av.page.locator(`[data-testid="outcome-verified-${oc}"]`).getAttribute('data-achievement') === 'achieved', '30 days against a 30-day target: achieved (not exceeded)')
  await av.page.click(`[data-testid="outcome-history-${oc}"] summary`)
  expect(await av.page.locator(`[data-testid="outcome-v1-${oc}"]`).count() === 1 && await av.page.locator(`[data-testid="outcome-v2-${oc}"]`).count() === 1, 'both versions in the history')
  const v = (await db.query(`SELECT count(*) FILTER (WHERE kind = 'result')::int r, count(*) FILTER (WHERE kind = 'evidence')::int e FROM portal.outcome_versions WHERE outcome_id = $1`, [oc])).rows[0]
  expect(v.r === 2 && v.e === 2, `two results and two evidence rows kept (${JSON.stringify(v)})`)
  expect(await count(`SELECT count(*)::int n FROM portal.outcome_verifications WHERE outcome_id = $1`, [oc]) === 2, 'return and verification both kept')
  await shot(av.page, 'outcome-verification-cycle', true)
  await th.ctx.close(); await av.ctx.close()
})

// ============ Item 3: engagement-to-outcome evidence
await t('Evidence chain: the approver sees event → rule → shown → interaction → measured → verified per decision, the report with its denominators and the association label', async () => {
  const s = await as('avery'); await s.page.goto('/internal/evidence'); await s.page.waitForSelector('[data-testid="chain"]')
  expect((await s.page.locator('[data-testid="association-label"]').textContent()) === 'Observed association, not causal attribution', 'labelled as association, not attribution')
  const row = (c) => s.page.locator(`[data-testid="chain-00000000-0000-4000-8000-00000000c00${c}"]`)
  expect(await row(1).count() === 1 && await row(2).count() === 1 && await row(3).count() === 1, 'the three seeded decisions are listed')
  const a = async (c, k) => row(c).getAttribute(k)
  expect(await a(1, 'data-rule') === 'journey-deliver-banner' && await a(1, 'data-impressions') === '1' && await a(1, 'data-clicks') === '1', 'decision 1: shown and clicked')
  expect(Number(await a(1, 'data-measured')) >= 3 && Number(await a(1, 'data-verified')) >= 1, `decision 1: later results ${await a(1, 'data-measured')} and verifications ${await a(1, 'data-verified')}`)
  expect(await a(3, 'data-impressions') === '0' && (await row(3).textContent()).includes('not shown'), 'decision 3: eligible, not shown')
  const v = async (k) => Number(await s.page.locator(`[data-testid="chain-${k}"]`).getAttribute('data-value'))
  const [el, sh, it, di, co, ve] = [await v('eligible'), await v('shown'), await v('interacted'), await v('dismissed'), await v('completed'), await v('verified')]
  expect(el >= 3 && sh >= 2 && sh <= el && it >= 1 && it <= sh && di >= 1 && di <= sh && co <= sh && ve >= 1, `report ${JSON.stringify({ el, sh, it, di, co, ve })}`)
  const defs = await s.page.locator('[data-testid="chain-report"]').textContent()
  expect(defs.includes('of eligible') && defs.includes('of shown') && defs.includes('journeys shown'), 'each figure states its denominator')
  expect((await s.page.locator('[data-testid="chain-denominators"]').textContent()).startsWith('Denominators:'), 'denominators defined on screen')
  await axe(s.page, 'evidence chain (approver)')
  await shot(s.page, 'evidence-chain', true)
  await s.ctx.close()
  const c = await as('cora'); await c.page.goto('/internal/evidence'); await c.page.waitForSelector('[data-testid="chain"]')
  expect(await c.page.locator('[data-testid="chain-00000000-0000-4000-8000-00000000c003"]').count() === 1 && await c.page.locator('[data-testid="chain-00000000-0000-4000-8000-00000000c001"]').count() === 0, 'consultant: delegated organisation only')
  await c.ctx.close()
})

// ============ Item 4: human workflows (assigned actions, demonstration routing)
const actionRow = (page, kind, journeyId) => page.locator(`[data-testid="actions-mine-table"] tr[data-kind="${kind}"][data-journey="${journeyId}"]`).first()
const actionId = async (loc) => (await loc.getAttribute('data-testid')).replace('action-', '')
async function waitStatus(page, id, st) { await page.waitForFunction(([i, s]) => document.querySelector(`[data-testid="action-${i}"]`)?.getAttribute('data-status') === s, [id, st], { timeout: 15000 }) }
await t('Assigned actions (consultant): discovery review routed on completion; help request respond → complete; correction requested; history and routing label', async () => {
  const churn = await jid('Contoso Analytics', 'reduce-churn'), edu = await jid('Contoso Analytics', 'improve-education')
  expect(churn, 'the retention journey completed in the conversation test exists')
  const s = await as('cora'); await s.page.goto('/workspace/actions'); await s.page.waitForSelector('[data-testid="actions-mine"]')
  expect((await s.page.locator('[data-testid="routing-label"]').textContent()) === 'Demonstration routing', 'routing labelled as demonstration')
  const dr = actionRow(s.page, 'discovery_review', churn), help = actionRow(s.page, 'help_request', edu)
  expect(await dr.count() === 1 && await dr.getAttribute('data-status') === 'open', 'discovery review routed to the delegated consultant when discovery completed')
  expect(await help.count() === 1 && await help.getAttribute('data-status') === 'open', 'seeded help request assigned to the consultant')
  await axe(s.page, 'assigned actions (consultant)')
  await shot(s.page, 'actions-consultant', true)
  const hid = await actionId(help)
  await s.page.click(`[data-testid="action-respond-${hid}"]`); await s.page.waitForSelector('.toast.err')
  expect(await s.page.locator(`[data-testid="action-${hid}"]`).getAttribute('data-status') === 'open', 'a response without a note is refused')
  await s.page.fill(`[data-testid="action-note-${hid}"]`, 'I can walk you through the Skilljar report on Tuesday (demo).')
  await s.page.click(`[data-testid="action-respond-${hid}"]`); await waitStatus(s.page, hid, 'responded')
  await s.page.click(`[data-testid="action-complete-${hid}"]`); await waitStatus(s.page, hid, 'completed')
  expect(await s.page.locator(`[data-testid="action-controls-${hid}"]`).count() === 0, 'no controls on a completed action')
  await s.page.click(`[data-testid="action-${hid}"] details summary`)
  expect((await s.page.locator(`[data-testid="action-${hid}"] details`).textContent()).includes('Responded → Completed'), 'completion history shown')
  const did = await actionId(dr)
  await s.page.fill(`[data-testid="action-note-${did}"]`, 'Please confirm the churn baseline: is 14% gross revenue churn? (demo)')
  await s.page.click(`[data-testid="action-correction-${did}"]`); await waitStatus(s.page, did, 'correction_requested')
  expect(await count(`SELECT count(*)::int n FROM portal.assigned_action_history WHERE action_id = $1`, [did]) === 2, 'routing + correction in the history')
  await s.ctx.close()
})

await t('Assigned actions (approver): commercial review routed on submission, never to the author, completes with the approval; outcome verifications closed by their reviews', async () => {
  const churn = await jid('Contoso Analytics', 'reduce-churn')
  const sam = await as('sam'); await sam.page.goto(`/workspace/journeys/${churn}?tab=recommendation`)
  await sam.page.click('[data-testid="create-proposal"]'); await sam.page.waitForSelector('[data-testid="proposal"]', { timeout: 20000 })
  await sam.page.click('[data-testid="submit-proposal"]'); await sam.page.waitForSelector('[data-testid="proposal"][data-status="in_review"]', { timeout: 15000 })
  const samId = (await db.query(`SELECT id FROM portal.principals WHERE subject = 'dev:sam'`)).rows[0].id
  expect(await count(`SELECT count(*)::int n FROM portal.assigned_actions WHERE kind = 'commercial_review' AND journey_id = $1 AND assignee = $2`, [churn, samId]) === 0, 'never routed to the author')
  await sam.page.goto('/workspace/actions'); await sam.page.waitForSelector('[data-testid="actions-others"]')
  const seen = sam.page.locator(`[data-testid="actions-others-table"] tr[data-kind="commercial_review"][data-journey="${churn}"]`)
  expect(await seen.count() === 1 && await seen.locator('[data-testid^="action-controls-"]').count() === 0, 'the customer sees the review on their journey, read-only')
  await sam.ctx.close()
  const av = await as('avery'); await av.page.goto('/workspace/actions'); await av.page.waitForSelector('[data-testid="actions-mine"]')
  const cr = actionRow(av.page, 'commercial_review', churn)
  expect(await cr.getAttribute('data-status') === 'open', 'commercial review open for the approver')
  const cid = await actionId(cr)
  await av.page.click(`[data-testid="action-open-${cid}"]`); await av.page.waitForURL(/tab=proposal/)
  await av.page.click('[data-testid="approve-proposal"]'); await av.page.waitForSelector('[data-testid="approved-version"]', { timeout: 15000 })
  await av.page.goto('/workspace/actions'); await av.page.waitForSelector('[data-testid="actions-mine"]')
  expect(await av.page.locator(`[data-testid="action-${cid}"]`).getAttribute('data-status') === 'completed', 'completed by the approval record')
  const tj = await jid('Tailspin Software', 'reduce-churn')
  const ov = await av.page.locator(`[data-testid="actions-mine-table"] tr[data-kind="outcome_verification"][data-journey="${tj}"]`).evaluateAll((rs) => rs.map((r) => r.getAttribute('data-status')))
  expect(ov.length >= 3 && ov.every((x) => x === 'completed'), `outcome verifications routed to the approver are closed by their reviews: ${ov.join(',')}`)
  await axe(av.page, 'assigned actions (approver)')
  await shot(av.page, 'actions-approver', true)
  await av.ctx.close()
})

await t('Assigned actions: negative permissions over HTTP: customer and other reviewer 403, partner and outsider 404; partner has no Actions page entry', async () => {
  const anyHelp = (await db.query(`SELECT id FROM portal.assigned_actions WHERE kind = 'discovery_review' ORDER BY created_at DESC LIMIT 1`)).rows[0].id
  for (const [who, want] of [['sam', 403], ['avery', 403], ['pat', 404], ['priya', 404], ['theo', 404]]) {
    const s = await as(who); const r = await s.api(`/portal-api/actions/${anyHelp}`, { move: 'complete' })
    expect(r.status() === want, `${who} → ${r.status()} (want ${want})`); await s.ctx.close()
  }
  const p = await as('pat'); await p.page.goto('/workspace')
  expect(await p.page.locator('[data-testid="nav-actions"]').count() === 0, 'partner: no Actions entry'); await p.ctx.close()
})

// ============ item 6: local website personalisation demo (/demo/website)
const DEMO = '/demo/website', MIGRATION = 'objective_migrate-platform'
async function demoState(page) {
  await page.waitForSelector('[data-testid="demo-website"]')
  return { consent: await page.locator('[data-testid="demo-website"]').getAttribute('data-consent'), variant: await page.locator('[data-testid="demo-variant"]').getAttribute('data-variant'),
    title: (await page.locator('[data-testid="demo-variant-title"]').textContent())?.trim(), label: (await page.locator('[data-testid="demo-label"]').textContent())?.trim() }
}
const aidCookie = async (ctx) => (await ctx.cookies()).find((c) => c.name === 'wig_aid')
async function demoAnon() {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage()
  const tracked = []; page.on('request', (r) => { if (new URL(r.url()).pathname === `${DEMO}/track`) tracked.push(r.postData()) })
  return { ctx, page, tracked }
}

await t('Website demo, consent absent: labelled as a local demo, generic fallback, a topic click sends nothing and sets no id', async () => {
  const d = await demoAnon()
  await d.page.goto(DEMO)
  let st = await demoState(d.page)
  expect(st.label === 'Local integration demo — not the public website', `label: ${st.label}`)
  expect(st.consent === 'absent' && st.variant === 'default-catalogue', `absent: ${JSON.stringify(st)}`)
  await d.page.click(`[data-testid="demo-topic-${MIGRATION}"]`); await d.page.waitForTimeout(400)
  await d.page.reload(); st = await demoState(d.page)
  expect(d.tracked.length === 0, `track called without consent: ${d.tracked.length}`)
  expect(st.variant === 'default-catalogue' && !(await aidCookie(d.ctx)), `after click: ${JSON.stringify(st)}`)
  await axe(d.page, 'demo website (no consent)')
  await shot(d.page, 'demo-website-fallback', true)
  await d.ctx.close()
})

await t('Website demo, consent granted: a viewed topic selects its approved variant; /track sets an anonymous httpOnly wig_aid', async () => {
  const d = await demoAnon()
  await d.page.goto(DEMO); await d.page.click('[data-testid="demo-consent-accept"]')
  await d.page.waitForSelector('[data-testid="demo-website"][data-consent="granted"]')
  await d.page.click(`[data-testid="demo-topic-${MIGRATION}"]`)
  await d.page.waitForSelector('[data-testid="demo-variant"][data-variant="case-migration"]', { timeout: 15000 })
  const st = await demoState(d.page), aid = await aidCookie(d.ctx)
  expect(d.tracked.length === 1 && JSON.parse(d.tracked[0]).assetKey === MIGRATION, `track body: ${d.tracked[0]}`)
  expect(/keeping five years of health history/i.test(st.title ?? ''), `variant title: ${st.title}`)
  expect(aid && aid.httpOnly && /^[0-9a-f-]{36}$/.test(aid.value), `wig_aid: ${JSON.stringify(aid)}`)
  await shot(d.page, 'demo-website-variant', true)
  // Withdrawal: back to the fallback and the anonymous id is deleted.
  // The withdrawal's own /track call deletes the id server-side: wait for its answer, not a fixed delay.
  const withdrawn = d.page.waitForResponse((r) => new URL(r.url()).pathname === `${DEMO}/track` && r.request().method() === 'POST', { timeout: 15000 })
  await d.page.click('[data-testid="demo-consent-reject"]')
  await d.page.waitForSelector('[data-testid="demo-website"][data-consent="denied"]', { timeout: 15000 })
  expect((await withdrawn).status() === 204, 'withdrawal /track answered 204'); await d.page.reload()
  const after = await demoState(d.page)
  expect(after.variant === 'default-catalogue' && !(await aidCookie(d.ctx)), `after withdrawal: ${JSON.stringify(after)}`)
  await d.ctx.close()
})

await t('Website demo, consent denied: generic fallback; /track answers 204 and collects nothing even when called directly', async () => {
  const d = await demoAnon()
  await d.page.goto(DEMO); await d.page.click('[data-testid="demo-consent-reject"]')
  await d.page.waitForSelector('[data-testid="demo-website"][data-consent="denied"]')
  const r = await d.ctx.request.post(`${DEMO}/track`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: { event: 'cta_clicked', assetKey: MIGRATION, path: DEMO } })
  expect(r.status() === 204 && !(await aidCookie(d.ctx)), `direct track without consent: ${r.status()}`)
  await d.page.click(`[data-testid="demo-topic-${MIGRATION}"]`); await d.page.waitForTimeout(400); await d.page.reload()
  const st = await demoState(d.page)
  expect(st.variant === 'default-catalogue' && st.consent === 'denied', `denied: ${JSON.stringify(st)}`)
  const bad = await d.ctx.request.post(`${DEMO}/track`, { headers: { origin: 'https://elsewhere.example', 'content-type': 'application/json' }, data: { event: 'cta_clicked', assetKey: MIGRATION } })
  expect(bad.status() === 403, `cross-origin track: ${bad.status()}`)
  await d.ctx.close()
})

await t('Website demo never links anonymous behaviour to a named person: signed in with consent, no portal event is written and no name is shown', async () => {
  const s = await as('sam')
  const sam = (await db.query(`SELECT id, display_name FROM portal.principals WHERE subject = 'dev:sam'`)).rows[0]
  const before = await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event LIKE 'web:%'`, [sam.id])
  await s.page.goto(DEMO); await s.page.click('[data-testid="demo-consent-accept"]')
  await s.page.waitForSelector('[data-testid="demo-website"][data-consent="granted"]')
  await s.page.click(`[data-testid="demo-topic-${MIGRATION}"]`)
  await s.page.waitForSelector('[data-testid="demo-variant"][data-variant="case-migration"]', { timeout: 15000 })
  const after = await count(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event LIKE 'web:%'`, [sam.id])
  expect(after === before, `portal events for the signed-in person changed: ${before} -> ${after}`)
  const text = await s.page.locator('[data-testid="demo-website"]').textContent()
  expect(!text.includes(sam.display_name) && !text.includes('Contoso'), 'the demo page shows no name or organisation')
  // Reset consent so later tests start as they did.
  await s.ctx.clearCookies({ name: 'wig_consent' }).catch(async () => { await s.ctx.clearCookies() })
  await s.ctx.close()
})

// ============ console (always last)
await t('Console: no page logged an error or an uncaught exception (expected 4xx resource lines counted separately)', async () => {
  const bad = consoleLog.filter((c) => !EXPECTED_4XX.test(c.text))
  writeFileSync(`test-results/e2e-m11-${BROWSER}-console.json`, JSON.stringify({ expected4xx: consoleLog.length - bad.length, errors: bad }, null, 2))
  expect(bad.length === 0, `${bad.length} console errors: ${bad.slice(0, 4).map((c) => `${c.url} ${c.text}`).join(' | ')}`)
})

await browser.close(); await db.end()
const failed = results.filter((r) => !r.ok)
writeFileSync(`test-results/e2e-m11-${BROWSER}.json`, JSON.stringify({ browser: BROWSER, passed: results.length - failed.length, total: results.length, results, axe: axeReport }, null, 2))
console.log(`\nE2E M11 ${BROWSER}: ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
