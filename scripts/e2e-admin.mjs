/**
 * M11 item 5: the real Payload admin UI, driven in a browser (Chromium). Not the REST API: every configuration step is
 * typed into /admin forms and saved with Payload's own Save draft / Publish changes / Restore this version buttons.
 * REST reads (with the admin's own session cookie) are used only to CHECK what the UI saved.
 *
 * Scenario (fictional data only): an experience administrator signs in to Payload with the seeded admin
 * (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD, per-run in CI), creates and edits a new objective as a draft, configures its
 * question set with a conditional branch, its journey template (pathway roadmap), an in-app engagement template and a
 * personalisation rule (an invalid one is refused first), its journey template (M12: stage names; an incomplete one is
 * refused first), simulates the draft rule in the portal's rule console,
 * publishes, and a customer persona then sees the new experience in the portal with no code change. The rule is then
 * edited (draft not live), published as a second version, and rolled back with Payload's native version restore.
 * A non-admin persona is refused by the admin and by the REST API.
 *
 * Needs: a fresh migrate + seed with SEED_ADMIN_PASSWORD set, the dev-persona build on BASE, DATABASE_URI (owner,
 * read-only checks). Writes test-results/e2e-admin-chromium.json and screenshots/m11/admin/*.png.
 * Every test that runs is listed in the result file; nothing is skipped silently. Tests share one scenario in order, so a
 * failure early on makes the later ones fail too (each with its own message).
 */
import { chromium } from 'playwright'
import pg from 'pg'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'ezra.quinn@example.test'
const PASSWORD = process.env.SEED_ADMIN_PASSWORD
const SHOTS = 'screenshots/m11/admin'
mkdirSync(SHOTS, { recursive: true }); mkdirSync('test-results', { recursive: true })
if (!PASSWORD) { console.error('SEED_ADMIN_PASSWORD is not set: the admin suite needs the seeded Payload admin'); process.exit(1) }
const db = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const browser = await chromium.launch()
const results = [], consoleLog = []
// 4xx lines are expected where a test asks for something it must not get (the non-admin checks); counted separately.
const EXPECTED_4XX = /status of 4\d\d/
const newContext = browser.newContext.bind(browser)
browser.newContext = async (o) => {
  const c = await newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, ...o })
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
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' })

// ---------------------------------------------------------------- fictional scenario keys (unique per run)
const RUN = Date.now().toString(36)
const K = {
  objective: `partner-enablement-${RUN}`, qs: `partner-enablement-${RUN}`, pathway: `partner-enablement-path-${RUN}`,
  template: `banner-partner-enablement-${RUN}`, rule: `banner-partner-enablement-${RUN}`, journeyTemplate: `reseller-journey-${RUN}`,
}
// M12: the journey template the new objective names (collection journey-templates): customer-facing stage names.
const JT = [['discover', 'Partner discovery', 'Tell us how you sell through partners today.', 'customer'], ['recommend', 'Enablement plan', 'We propose the enablement path for your tiers.', 'joint'],
  ['validate', 'Programme proposal', 'Scope and fictional demonstration pricing are drafted.', 'wigmore'], ['approve', 'Sign-off', 'An authorised approver signs the programme off.', 'wigmore'],
  ['deliver', 'Partner rollout', 'Partners are enabled tier by tier.', 'joint'], ['measure', 'Partner results', 'Partner-sourced results are measured and verified.', 'joint']]
const TITLE_V1 = 'Enable a reseller channel', TITLE = 'Enable your reseller partners'
const BANNER = 'Partner enablement: list your reseller tiers'
const S = {} // ids the UI created

// ---------------------------------------------------------------- Payload admin helpers (real UI)
async function adminSession() {
  const ctx = await browser.newContext(); const page = await ctx.newPage()
  await page.goto('/admin/login')
  await page.fill('#field-email', EMAIL); await page.fill('#field-password', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForURL((u) => u.pathname.startsWith('/admin') && !u.pathname.startsWith('/admin/login'), { timeout: 30000 })
  return { ctx, page }
}
let admin
const toast = (page, re) => page.locator('.payload-toast-container li, .payload-toast-container [data-sonner-toast]').filter({ hasText: re }).first().waitFor({ timeout: 20000 })
async function create(page, slug) {
  await page.goto(`/admin/collections/${slug}/create`)
  await page.waitForSelector('#action-save-draft, #action-save', { timeout: 30000 })
}
/** Save draft (drafts are validated too: versions.drafts.validate). Returns the new or current document id. */
async function saveDraft(page, slug) {
  await page.click('#action-save-draft')
  await page.waitForURL(new RegExp(`/admin/collections/${slug}/\\d+`), { timeout: 30000 })
  await toast(page, /saved|success/i)
  await page.waitForTimeout(300)
  return Number(new URL(page.url()).pathname.split('/').pop())
}
async function publish(page, slug) {
  await page.click('#action-save')
  await page.waitForURL(new RegExp(`/admin/collections/${slug}/\\d+`), { timeout: 30000 })
  await toast(page, /success|published|updated/i)
  await page.waitForTimeout(300)
  return Number(new URL(page.url()).pathname.split('/').pop())
}
/** A Monaco JSON field: select all, replace with the JSON text (insertText avoids auto-closed brackets). */
async function setJson(page, path, value) {
  const ed = page.locator(`#field-${path} .monaco-editor`).first()
  await ed.waitFor({ state: 'visible', timeout: 30000 })
  await ed.click()
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.press('Delete')
  await page.keyboard.insertText(typeof value === 'string' ? value : JSON.stringify(value))
  await page.waitForTimeout(150)
}
/** A Payload select (react-select): open it and click the option with exactly this label. */
async function choose(page, path, label) {
  await page.locator(`#field-${path} .rs__control`).first().click()
  await page.locator('.rs__option').filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).first().click()
}
/** A hasMany text field (react-select creatable): type each value and press Enter. */
async function addValues(page, path, values) {
  const input = page.locator(`.field-${path} input`).first()
  for (const v of values) { await input.click(); await input.fill(v); await page.keyboard.press('Enter') }
}
/** What the UI saved, read back with the admin's own session (draft=true: newest version, draft or not). */
// Cookie-authenticated REST reads say where they come from, as a same-origin browser fetch does (Origin): Payload's csrf
// allowlist (F11) refuses the admin cookie on a request with neither Origin nor Sec-Fetch-Site.
const SAME = { headers: { origin: BASE } }
const doc = async (slug, id, draft = true) => (await admin.page.request.get(`/api/${slug}/${id}?depth=0&draft=${draft}`, SAME)).json()

// ---------------------------------------------------------------- portal persona helpers
async function as(persona) {
  const ctx = await browser.newContext()
  const r = await ctx.request.post('/auth/dev', { headers: { origin: BASE, 'content-type': 'application/json' }, data: { persona } })
  expect(r.ok(), `sign-in ${persona}: ${r.status()}`)
  return { ctx, page: await ctx.newPage() }
}
/** The banner the customer sees on their overview (fresh load each time: configuration is read per request). */
async function overviewBanner(page) {
  await page.goto('/workspace'); await page.waitForLoadState('networkidle')
  const b = page.locator('[data-testid="engagement-banner"]')
  return (await b.count()) ? { rule: await b.getAttribute('data-rule'), version: await b.getAttribute('data-rule-version'), template: await b.getAttribute('data-template'), text: (await b.innerText()).trim() } : null
}

// ================================================================ tests
await t('Admin login: the seeded experience administrator signs in to /admin and sees the Experience collections', async () => {
  admin = await adminSession()
  await admin.page.goto('/admin'); await admin.page.waitForLoadState('networkidle')
  await admin.page.getByText('Objectives', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30000 })
  for (const label of ['Objectives', 'Question Sets', 'Pathways', 'Personalization Rules', 'Engagement Templates']) {
    expect(await admin.page.getByText(label, { exact: true }).filter({ visible: true }).count() > 0, `dashboard lists ${label}`)
  }
  const me = await (await admin.page.request.get('/api/users/me', SAME)).json()
  expect(me.user?.email === EMAIL && me.user?.roles?.includes('experience_admin'), `signed in as the seeded admin (${me.user?.email})`)
})

await t('Objective: created as a draft and edited in the admin form; the edit is a new version', async () => {
  const p = admin.page
  await create(p, 'objectives')
  await p.fill('#field-key', K.objective)
  await p.fill('#field-title', TITLE_V1)
  await p.fill('#field-summary', 'Give reseller partners a structured path to sell and deliver alongside you (fictional demo objective).')
  await p.fill('#field-questionSetKey', K.qs)
  await p.fill('#field-journeyTemplateKey', K.journeyTemplate) // M12: its own journey template (published below)
  await p.fill('#field-sort', '99')
  S.objective = await saveDraft(p, 'objectives')
  // Edit: a new title, saved as a draft again.
  await p.fill('#field-title', TITLE)
  await saveDraft(p, 'objectives')
  const d = await doc('objectives', S.objective)
  expect(d.title === TITLE && d.key === K.objective && d._status === 'draft', `saved draft: ${d.title} / ${d._status}`)
  const v = await (await p.request.get(`/api/objectives/versions?where[parent][equals]=${S.objective}&limit=10&depth=0`, SAME)).json()
  expect(v.totalDocs >= 2, `two draft versions recorded (${v.totalDocs})`)
})

await t('Draft objective is not live: not on the home page, its explore page is not found, the runtime does not read it', async () => {
  const s = await as('sam')
  await s.page.goto('/'); await s.page.waitForLoadState('networkidle')
  expect(await s.page.locator(`[data-testid="objective-${K.objective}"]`).count() === 0, 'draft objective listed on the home page')
  const r = await s.page.goto(`/explore/${K.objective}`)
  expect(r.status() === 404, `explore page for a draft objective: ${r.status()}`)
  const pub = await (await s.ctx.request.get(`/api/objectives?where[key][equals]=${K.objective}&depth=0`)).json()
  expect((pub.docs ?? []).length === 0, 'REST without a Payload session returns no draft')
  await s.ctx.close()
})

await t('Question set: configured in the array editor with a conditional branch (visibleWhen) and published', async () => {
  const p = admin.page
  await create(p, 'question-sets')
  await p.fill('#field-key', K.qs); await p.fill('#field-version', '1'); await p.fill('#field-title', 'Partner enablement discovery')
  await p.click('.array-field__add-row')
  await p.fill('#field-questions__0__qid', 'pe_channel')
  await p.fill('#field-questions__0__prompt', 'How do you sell today?')
  await p.fill('#field-questions__0__reason', 'Partner enablement only applies when you sell through partners.')
  await choose(p, 'questions__0__type', 'single')
  await setJson(p, 'questions__0__options', [{ value: 'resellers', label: 'Through reseller partners' }, { value: 'direct', label: 'Direct only' }])
  await p.fill('#field-questions__0__decision', 'Partner enablement pathway')
  await choose(p, 'questions__0__summaryGroup', 'objective')
  await p.click('.array-field__add-row')
  await p.fill('#field-questions__1__qid', 'pe_reseller_count')
  await p.fill('#field-questions__1__prompt', 'How many reseller partners do you work with?')
  await p.fill('#field-questions__1__reason', 'Sizes the enablement programme.')
  await choose(p, 'questions__1__type', 'number')
  await setJson(p, 'questions__1__visibleWhen', { q: 'pe_channel', op: 'eq', value: 'resellers' })
  await p.fill('#field-questions__1__decision', 'Programme size')
  await choose(p, 'questions__1__summaryGroup', 'context')
  S.qs = await publish(p, 'question-sets')
  const d = await doc('question-sets', S.qs)
  expect(d._status === 'published' && d.questions?.length === 2, `published with ${d.questions?.length} questions (${d._status})`)
  expect(JSON.stringify(d.questions[1].visibleWhen) === JSON.stringify({ q: 'pe_channel', op: 'eq', value: 'resellers' }), `branch saved: ${JSON.stringify(d.questions[1].visibleWhen)}`)
  expect(Array.isArray(d.questions[0].options) && d.questions[0].options.length === 2, 'options saved as JSON')
})

await t('Journey template: the pathway (roadmap stages) for the objective configured and published', async () => {
  const p = admin.page
  await create(p, 'pathways')
  await p.fill('#field-key', K.pathway); await p.fill('#field-title', 'Reseller enablement programme (demonstration)')
  await addValues(p, 'objectiveKeys', [K.objective])
  await p.fill('#field-why', 'You sell through resellers, so a shared enablement path comes first (fictional demo pathway).')
  await setJson(p, 'roadmap', [{ stage: 'Partner tiers', workstream: 'Programme', milestones: ['Tiers and owners agreed'], effortDays: 5, dependsOn: [] },
    { stage: 'Enablement path', workstream: 'Content', milestones: ['First partner path published'], effortDays: 10, dependsOn: ['Partner tiers'] }])
  S.pathway = await publish(p, 'pathways')
  const d = await doc('pathways', S.pathway)
  expect(d._status === 'published' && d.objectiveKeys?.includes(K.objective) && d.roadmap?.length === 2, `pathway saved: ${JSON.stringify({ s: d._status, k: d.objectiveKeys, r: d.roadmap?.length })}`)
})

await t('Journey template (M12): the stage array is configured in the admin; an incomplete template is refused on Save draft; published', async () => {
  const p = admin.page
  await create(p, 'journey-templates')
  await p.fill('#field-key', K.journeyTemplate); await p.fill('#field-title', 'Reseller journey (demonstration)')
  const row = async (i) => {
    const [stage, label, summary, owner] = JT[i]
    await p.click('.array-field__add-row')
    await choose(p, `stages__${i}__stage`, stage)
    await p.fill(`#field-stages__${i}__label`, label); await p.fill(`#field-stages__${i}__summary`, summary)
    await choose(p, `stages__${i}__owner`, owner)
  }
  await row(0); await row(1)
  // Two stages only: the validator (src/engine/journeyTemplate.ts validateStages) refuses it, drafts included.
  await p.click('#action-save-draft')
  await toast(p, /invalid|error/i)
  await p.waitForTimeout(300)
  expect(new URL(p.url()).pathname.endsWith('/create'), `nothing saved: ${p.url()}`)
  const err = (await p.locator('.field-error, .payload-toast-container').allTextContents()).join(' | ')
  expect(/stages/i.test(err), `the error names the stages field: "${err.slice(0, 200)}"`)
  await shot(p, 'admin-journey-template-incomplete')
  for (let i = 2; i < JT.length; i++) await row(i)
  S.journeyTemplate = await publish(p, 'journey-templates')
  const d = await doc('journey-templates', S.journeyTemplate)
  expect(d._status === 'published' && d.key === K.journeyTemplate && JSON.stringify(d.stages?.map((x) => x.label)) === JSON.stringify(JT.map((x) => x[1])), `template saved: ${d._status} ${JSON.stringify(d.stages?.map((x) => x.label))}`)
  await shot(p, 'admin-journey-template')
})

await t('Engagement template: an in-app banner created and published', async () => {
  const p = admin.page
  await create(p, 'engagement-templates')
  await p.fill('#field-key', K.template)
  await choose(p, 'channel', 'in_app'); await choose(p, 'purpose', 'service'); await choose(p, 'kind', 'banner')
  await p.fill('#field-subject', BANNER)
  await p.fill('#field-body', 'Hi {{name}}, start {{objective}} by listing your reseller tiers and who owns each.')
  S.template = await publish(p, 'engagement-templates')
  const d = await doc('engagement-templates', S.template)
  expect(d._status === 'published' && d.kind === 'banner' && d.channel === 'in_app', `template saved: ${d._status} ${d.kind} ${d.channel}`)
})

await t('Invalid configuration is refused with a visible error: a rule whose action is not an allowed type is not saved', async () => {
  const p = admin.page
  await create(p, 'personalization-rules')
  await p.fill('#field-ruleId', K.rule); await p.fill('#field-name', 'Banner: partner enablement (admin e2e)')
  await choose(p, 'trigger', 'portal_visit')
  await setJson(p, 'action', { type: 'launch_rockets', templateKey: K.template })
  await p.click('#action-save-draft')
  await toast(p, /invalid|error/i)
  await p.waitForTimeout(300)
  await shot(p, 'admin-invalid-rule')
  const toastText = (await p.locator('.payload-toast-container').textContent()) ?? ''
  expect(/invalid/i.test(toastText) && /action/i.test(toastText), `visible error toast names the field: "${toastText.slice(0, 160)}"`)
  // The field itself is flagged: Payload marks the field wrapper with "error" and renders its message in .field-error.
  const flagged = await p.evaluate(() => {
    const ed = document.getElementById('field-action')
    const wrap = ed?.closest('.field-type')
    return { cls: wrap?.className ?? null, msg: [...document.querySelectorAll('.field-error')].map((e) => e.textContent ?? '').join(' | ') }
  })
  expect(/\berror\b/.test(flagged.cls ?? '') || /not an allowed value/.test(flagged.msg), `action field flagged: ${JSON.stringify(flagged)}`)
  expect(/\/create$/.test(new URL(p.url()).pathname), `still on the create form (${p.url()})`)
  const api = await (await p.request.get(`/api/personalization-rules?where[ruleId][equals]=${K.rule}&draft=true&depth=0`, SAME)).json()
  expect(Array.isArray(api.docs) && api.docs.length === 0, `no rule saved (REST found ${api.docs?.length})`)
})

await t('Personalisation rule: configured (conditions, audience, action, placement) and saved as a draft', async () => {
  const p = admin.page
  // The invalid-save error toast from the previous test is still stacked (Sonner keeps error toasts until closed): the
  // stray red toast behind the success toast in the M11 screenshot. It is that real, expected error, not a new one.
  // Close it, as a person would, so this screenshot shows only this save's outcome.
  const stale = p.locator('.payload-toast-container [data-sonner-toast]')
  const staleText = (await stale.allTextContents()).join(' | ')
  expect(!staleText || /invalid|error/i.test(staleText), `only the expected error toast is left over: "${staleText.slice(0, 160)}"`)
  for (let i = 0; i < 5 && (await stale.count()); i++) { await stale.first().locator('[data-close-button]').click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(400) }
  // Same form, now valid.
  await setJson(p, 'conditions', { all: [{ ctx: 'view', op: 'eq', value: 'overview' }, { ctx: 'objectiveKeys', op: 'includes', value: K.objective }] })
  await p.fill('#field-priority', '900')
  await setJson(p, 'eligibility', { roles: ['customer'] })
  await setJson(p, 'action', { type: 'show_engagement', templateKey: K.template })
  await choose(p, 'channel', 'in_app'); await choose(p, 'placement', 'banner')
  S.rule = await saveDraft(p, 'personalization-rules')
  await shot(p, 'admin-rule-config')
  const d = await doc('personalization-rules', S.rule)
  expect(d._status === 'draft' && d.action?.type === 'show_engagement' && d.placement === 'banner' && d.ruleVersion === 0, `draft rule: ${JSON.stringify({ s: d._status, a: d.action, v: d.ruleVersion })}`)
})

const simCtx = { roles: ['customer'], view: 'overview', objectiveKeys: [K.objective] }
async function simulate(page, includeDrafts) {
  await page.goto('/internal/rules'); await page.waitForLoadState('networkidle')
  await page.selectOption('[data-testid="sim-preset"]', 'custom')
  await page.selectOption('[data-testid="sim-custom-trigger"]', 'portal_visit')
  await page.selectOption('[data-testid="sim-custom-placement"]', 'banner')
  await page.fill('[data-testid="sim-custom-ctx"]', JSON.stringify(simCtx))
  if (await page.isChecked('[data-testid="sim-drafts"]') !== includeDrafts) await page.click('[data-testid="sim-drafts"]')
  await page.click('[data-testid="sim-run"]')
  await page.waitForSelector('[data-testid="sim-result"]', { timeout: 15000 })
  return { rule: await page.locator('[data-testid="sim-result"]').getAttribute('data-rule'), text: await page.locator('[data-testid="sim-result"]').innerText() }
}
await t('Rule preview: the portal simulator selects the draft rule only when drafts are included; bad context JSON is refused', async () => {
  const e = await as('ezra')
  expect(await e.page.goto('/internal/rules').then((r) => r.status()) === 200, 'rule console opens')
  expect(await e.page.locator(`[data-testid="rule-${K.rule}"]`).count() === 1, 'the new rule is listed in the console')
  const status = (await e.page.locator(`[data-testid="rule-status-${K.rule}"]`).textContent()) ?? ''
  expect(/draft changes/i.test(status), `listed with draft changes (${status})`)
  const withDrafts = await simulate(e.page, true)
  expect(withDrafts.rule === K.rule && /unpublished draft/.test(withDrafts.text), `with drafts: ${withDrafts.rule} · ${withDrafts.text.slice(0, 120)}`)
  await e.page.screenshot({ path: `${SHOTS}/rule-simulation.png`, fullPage: true })
  const without = await simulate(e.page, false)
  expect(without.rule !== K.rule, `published only: ${without.rule}`)
  await e.page.fill('[data-testid="sim-custom-ctx"]', '{ not json')
  await e.page.click('[data-testid="sim-run"]')
  expect(await e.page.locator('[data-testid="sim-custom-error"]').isVisible(), 'invalid context JSON shows an error')
  await e.ctx.close()
})

await t('Draft rule is not live: a customer on the new objective does not see it (objective still a draft too)', async () => {
  const s = await as('sam')
  const b = await overviewBanner(s.page)
  expect(!b || b.rule !== K.rule, `draft rule shown: ${JSON.stringify(b)}`)
  await s.ctx.close()
})

await t('Publish: the objective and the rule are published from their admin forms; the objective is now live', async () => {
  const p = admin.page
  await p.goto(`/admin/collections/objectives/${S.objective}`); await p.waitForSelector('#action-save')
  await publish(p, 'objectives')
  await p.goto(`/admin/collections/personalization-rules/${S.rule}`); await p.waitForSelector('#action-save')
  await publish(p, 'personalization-rules')
  const r = await doc('personalization-rules', S.rule, false)
  expect(r._status === 'published' && r.ruleVersion === 1, `rule published as v${r.ruleVersion} (${r._status})`)
  const s = await as('sam')
  await s.page.goto('/'); await s.page.waitForLoadState('networkidle')
  expect(await s.page.locator(`[data-testid="objective-${K.objective}"]`).count() === 1, 'published objective listed on the home page')
  await s.page.goto(`/explore/${K.objective}`)
  expect(await s.page.getByRole('heading', { name: TITLE, level: 1 }).isVisible(), 'explore page shows the edited title')
  expect(await s.page.getByText('How do you sell today?').isVisible(), 'first question from the new question set')
  expect(await s.page.getByText('Reseller enablement programme (demonstration)').isVisible(), 'journey template (pathway) listed')
  await s.ctx.close()
})

await t('End to end, no code change: the customer starts the new objective, the conditional question branches, and the new rule shows the new banner', async () => {
  const s = await as('sam')
  await s.page.goto(`/explore/${K.objective}`)
  await s.page.click(`[data-testid="start-${K.objective}"]`)
  await s.page.waitForURL(/\/workspace\/journeys\/[0-9a-f-]+\/discover/, { timeout: 20000 })
  S.journey = new URL(s.page.url()).pathname.split('/')[3]
  const form = '[data-testid="question-form"]'
  await s.page.waitForSelector(`${form}[data-qid="pe_channel"]`, { timeout: 15000 })
  // Direct only: the branch stays hidden and discovery is ready for review.
  await s.page.click('[data-testid="choice-direct"]'); await s.page.click('[data-testid="question-next"]')
  await s.page.waitForSelector('[data-testid="discovery-review"]', { timeout: 15000 })
  expect(await s.page.locator(`${form}[data-qid="pe_reseller_count"]`).count() === 0, 'branch hidden for "direct"')
  // Resellers: the conditional question appears.
  await s.page.click('[data-testid="jump-pe_channel"]'); await s.page.waitForSelector(`${form}[data-qid="pe_channel"]`)
  await s.page.click('[data-testid="choice-resellers"]'); await s.page.click('[data-testid="question-next"]')
  await s.page.waitForSelector(`${form}[data-qid="pe_reseller_count"]`, { timeout: 15000 })
  await s.page.fill('[data-testid="answer-number"]', '12'); await s.page.click('[data-testid="question-next"]')
  await s.page.waitForSelector('[data-testid="discovery-review"]', { timeout: 15000 })
  const pinned = (await db.query('SELECT question_set_key, question_set_version FROM portal.journeys WHERE id = $1', [S.journey])).rows[0]
  expect(pinned?.question_set_key === K.qs && pinned?.question_set_version === 1, `journey pinned to ${pinned?.question_set_key}@${pinned?.question_set_version}`)
  const b = await overviewBanner(s.page)
  expect(b?.rule === K.rule && b?.template === K.template && b.version === '1' && b.text.includes(BANNER), `overview banner: ${JSON.stringify(b)}`)
  await shot(s.page, 'customer-new-experience')
  await s.ctx.close()
})

const trackerOf = async (page, journeyId) => {
  await page.goto(`/workspace/journeys/${journeyId}`); await page.waitForSelector('[data-testid="journey-stages"]')
  const ol = page.locator('[data-testid="journey-stages"]')
  return { template: await ol.getAttribute('data-template'), labels: await ol.locator('li').evaluateAll((ls) => ls.map((l) => l.childNodes[0].textContent)),
    current: await page.locator('[data-testid="journey-stage"]').getAttribute('data-stage-key'), summary: (await page.locator('[data-testid="journey-stage-summary"]').textContent().catch(() => null)) ?? '' }
}
await t('Journey template, no code change (M12): the customer’s new journey shows the published stage names and explanation; other journeys keep the standard template; a draft edit is not live', async () => {
  expect(S.journey, 'the customer journey from the previous test')
  const s = await as('sam')
  const tr = await trackerOf(s.page, S.journey)
  expect(tr.template === K.journeyTemplate, `template ${tr.template}`)
  expect(JSON.stringify(tr.labels) === JSON.stringify(JT.map((x) => x[1])), `labels ${tr.labels.join(' | ')}`)
  expect(tr.current === 'discover' && tr.summary.includes(JT[0][2]), `current ${tr.current}: "${tr.summary}"`)
  await shot(s.page, 'customer-journey-template')
  const std = (await db.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = 'Contoso Analytics' AND j.objective_key = 'improve-education' ORDER BY j.started_at LIMIT 1`)).rows[0].id
  const st = await trackerOf(s.page, std)
  expect(st.template === 'standard' && st.labels[0] === 'Discovery', `standard journey: ${st.template} ${st.labels[0]}`)
  // A draft edit of the template is not what customers see.
  const p = admin.page
  await p.goto(`/admin/collections/journey-templates/${S.journeyTemplate}`); await p.waitForSelector('#field-stages__0__label', { timeout: 30000 })
  await p.fill('#field-stages__0__label', 'Partner discovery (draft)')
  await saveDraft(p, 'journey-templates')
  const after = await trackerOf(s.page, S.journey)
  expect(after.labels[0] === JT[0][1], `a draft label is not live: ${after.labels[0]}`)
  await s.ctx.close()
})

await t('Rule versioning: an edit saved as a draft is not live; publishing it makes version 2 live', async () => {
  const p = admin.page
  await p.goto(`/admin/collections/personalization-rules/${S.rule}`); await p.waitForSelector('#action-save-draft')
  await setJson(p, 'action', { type: 'show_engagement', templateKey: 'banner-welcome-back' })
  await saveDraft(p, 'personalization-rules')
  const s = await as('sam')
  let b = await overviewBanner(s.page)
  expect(b?.rule === K.rule && b.template === K.template, `draft edit leaked: ${JSON.stringify(b)}`)
  await publish(p, 'personalization-rules')
  const r = await doc('personalization-rules', S.rule, false)
  expect(r.ruleVersion === 2 && r.action?.templateKey === 'banner-welcome-back', `v${r.ruleVersion} ${r.action?.templateKey}`)
  b = await overviewBanner(s.page)
  expect(b?.rule === K.rule && b.template === 'banner-welcome-back' && b.version === '2', `after publish: ${JSON.stringify(b)}`)
  await s.ctx.close()
})

await t('Rollback with Payload\'s native versions: restoring the first published version makes its banner live again', async () => {
  const p = admin.page
  await p.goto(`/admin/collections/personalization-rules/${S.rule}/versions`); await p.waitForLoadState('networkidle')
  const rows = await p.locator('table tbody tr').count()
  expect(rows >= 3, `versions list shows ${rows} rows`)
  await shot(p, 'admin-rule-versions')
  // The first PUBLISHED version (template = the new banner), found with the admin's session, restored in the UI.
  const vs = await (await p.request.get(`/api/personalization-rules/versions?where[parent][equals]=${S.rule}&sort=createdAt&limit=50&depth=0`, SAME)).json()
  const v1 = vs.docs.find((v) => v.version?._status === 'published' && v.version?.action?.templateKey === K.template)
  expect(v1, `first published version found among ${vs.docs.length}`)
  await p.goto(`/admin/collections/personalization-rules/${S.rule}/versions/${v1.id}`)
  await p.getByRole('button', { name: 'Restore this version', exact: true }).click()
  await p.getByRole('button', { name: /^confirm$/i }).click()
  await p.waitForURL(new RegExp(`/admin/collections/personalization-rules/${S.rule}$`), { timeout: 30000 })
  const r = await doc('personalization-rules', S.rule, false)
  expect(r._status === 'published' && r.action?.templateKey === K.template, `restored: ${r._status} ${r.action?.templateKey} ruleVersion ${r.ruleVersion}`)
  S.restoredRuleVersion = r.ruleVersion
  const s = await as('sam')
  const b = await overviewBanner(s.page)
  expect(b?.rule === K.rule && b.template === K.template && b.text.includes(BANNER), `after restore: ${JSON.stringify(b)}`)
  await s.ctx.close()
})

await t('Non-admin personas are refused: a signed-in customer gets the Payload login, not the admin; REST refuses rules', async () => {
  const s = await as('sam')
  await s.page.goto('/admin/collections/personalization-rules')
  await s.page.waitForURL(/\/admin\/login/, { timeout: 20000 })
  await s.page.locator('#field-email').waitFor({ state: 'visible', timeout: 30000 })
  const r = await s.ctx.request.get('/api/personalization-rules?depth=0')
  expect(r.status() === 403, `REST rules for a non-admin: ${r.status()}`)
  const u = await s.ctx.request.get('/api/users?depth=0')
  expect(u.status() === 403, `REST users for a non-admin: ${u.status()}`)
  // A portal administrator persona is not a Payload login either (two separate identities, ADR-006).
  const e = await as('ezra')
  await e.page.goto('/admin'); await e.page.waitForURL(/\/admin\/login/, { timeout: 20000 })
  await s.ctx.close(); await e.ctx.close()
})

await t('Console: no admin or portal page logged an error or an uncaught exception (expected 4xx lines counted separately)', async () => {
  const bad = consoleLog.filter((c) => !EXPECTED_4XX.test(c.text))
  writeFileSync('test-results/e2e-admin-chromium-console.json', JSON.stringify({ expected4xx: consoleLog.length - bad.length, errors: bad }, null, 2))
  expect(bad.length === 0, `${bad.length} console errors: ${bad.slice(0, 4).map((c) => `${c.url} ${c.text}`).join(' | ')}`)
})

// Security pass F11: Payload's auth cookie is HttpOnly + SameSite=Strict and is honoured only for the portal origin.
await t('Admin cookie: HttpOnly SameSite=Strict, and a cookie-authenticated request from a foreign Origin is not signed in', async () => {
  const c = await browser.newContext()
  const r = await c.request.post('/api/users/login', { data: { email: EMAIL, password: PASSWORD }, headers: { 'content-type': 'application/json' } })
  expect(r.status() === 200, `admin login: HTTP ${r.status()}`)
  const sc = r.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value).find((v) => /^payload-token=/.test(v)) ?? ''
  expect(/httponly/i.test(sc) && /samesite=strict/i.test(sc), `payload-token cookie flags: ${sc.replace(/=[^;]+/, '=…')}`)
  const same = await (await c.request.get('/api/users/me', { headers: { origin: BASE } })).json()
  expect(same.user?.email === EMAIL, `same Origin: signed in (${same.user?.email ?? null})`)
  const bare = await (await c.request.get('/api/users/me')).json()
  expect(!bare.user, `no Origin and no Sec-Fetch-Site (non-browser replay of the cookie): not signed in (${bare.user?.email ?? null})`)
  const foreign = await (await c.request.get('/api/users/me', { headers: { origin: 'https://evil.example' } })).json()
  expect(!foreign.user, `foreign Origin: not signed in (${foreign.user?.email ?? null})`)
  const del = await c.request.delete('/api/packages?where[id][exists]=true', { headers: { origin: 'https://evil.example' } })
  expect(del.status() >= 400, `foreign-Origin DELETE /api/packages with the admin cookie: HTTP ${del.status()}`)
  console.log(`  admin cookie: ${sc.split(';').slice(1).map((x) => x.trim()).join('; ')}; foreign Origin me → ${JSON.stringify(foreign.user ?? null)}; DELETE → ${del.status()}`)
  await c.close()
})

// Security pass: Payload admin lockout over the wire (users auth maxLoginAttempts 5 / lockTime 15 min). Runs last: it locks
// the seeded admin, then unlocks it in this job's own database so a re-run starts clean.
await t('Admin lockout: 5 wrong passwords lock the account; the right password is then refused until the lock is cleared', async () => {
  const c = await browser.newContext()
  const login = (password) => c.request.post('/api/users/login', { data: { email: EMAIL, password }, headers: { 'content-type': 'application/json' } })
  const codes = []
  for (let i = 0; i < 5; i++) codes.push((await login(`wrong-password-${i}`)).status())
  expect(codes.every((x) => x === 401), `5 wrong passwords: ${codes.join(',')}`)
  const locked = await login(PASSWORD)
  const body = await locked.text()
  expect(locked.status() === 401 && /lock/i.test(body), `right password while locked: HTTP ${locked.status()} ${body.slice(0, 160)}`)
  const row = (await db.query('SELECT login_attempts, lock_until FROM users WHERE email = $1', [EMAIL])).rows[0]
  expect(row && row.lock_until && new Date(row.lock_until).getTime() > Date.now() + 10 * 60 * 1000, `lock_until ~15 min ahead: ${JSON.stringify(row)}`)
  await db.query('UPDATE users SET login_attempts = 0, lock_until = NULL WHERE email = $1', [EMAIL])
  const ok = await login(PASSWORD)
  expect(ok.status() === 200, `after the lock is cleared: HTTP ${ok.status()}`)
  console.log(`  lockout: wrong x5 -> ${codes.join(',')}; right while locked -> ${locked.status()}; after unlock -> ${ok.status()}`)
  await c.close()
})

await admin?.ctx.close(); await browser.close(); await db.end()
const failed = results.filter((r) => !r.ok)
writeFileSync('test-results/e2e-admin-chromium.json', JSON.stringify({ browser: 'chromium', passed: results.length - failed.length, total: results.length, results, scenario: K, restoredRuleVersion: S.restoredRuleVersion ?? null }, null, 2))
console.log(`\nE2E ADMIN chromium: ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
