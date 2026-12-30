/** M10 unit tests: rule preview reasons, frequency controls, consent gate, persona experience, multichannel policy,
 * the website consent mirror, and Payload validators for the M10 configuration. Run: npx tsx --test scripts/unit-m10-test.ts */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explain } from '../src/engine/conditions'
import { decide, eligibility, frequencyBlock, placementOf, type DecisionInput, type Rule } from '../src/engine/decision'
import { emphasise, experienceFor, personaOf, type ExperienceFacts } from '../src/engine/experience'
import { planDelivery, type PolicyInput } from '../src/engine/channels'
import { decodeConsent, encodeConsent, performanceGranted, PORTAL_COOKIE_POLICY } from '../src/lib/consent'
import { validators } from '../src/collections/config'
import { ENGAGEMENT_TEMPLATES, IN_APP_TEMPLATES, M10_RULES, RULES } from '../src/seed/config-data'

const rule = (o: Partial<Rule> = {}): Rule => ({ ruleId: 'r', name: 'r', version: 1, status: 'published', trigger: 'portal_visit', priority: 10, action: { type: 'show_engagement', templateKey: 't' }, channel: 'in_app', placement: 'card', ...o })
const base: DecisionInput = { trigger: 'portal_visit', authorized: true, ctx: { roles: ['customer'], view: 'overview' }, rules: [] }
const NOW = new Date('2026-12-30T12:00:00Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()

// ---------- requirement 1: preview explains condition by condition
test('preview: every leaf condition is explained with the value it saw, and the result matches evaluate()', () => {
  const c = { all: [{ ctx: 'activeJourneys', op: 'gt', value: 0 }, { any: [{ q: 'lms_status', op: 'eq', value: 'skilljar' }, { ctx: 'existingCustomer', op: 'eq', value: true }] }, { not: { ctx: 'journeyClosed', op: 'eq', value: true } }] } as const
  const k = explain(c as never, { lms_status: { state: 'answered', value: 'none' } }, { activeJourneys: 2, existingCustomer: true, journeyClosed: false })
  assert.equal(k.length, 4)
  assert.deepEqual(k.map((x) => x.pass), [true, false, true, true])
  assert.match(k[0].test, /^all of › context activeJourneys gt 0$/); assert.equal(k[0].actual, 2)
  assert.match(k[1].test, /any of › answer lms_status eq "skilljar"/); assert.equal(k[1].actual, 'none')
  assert.match(k[3].test, /not › context journeyClosed/)
  assert.deepEqual(explain(null, {}, {}), [{ test: 'no conditions (always matches)', pass: true }])
})
test('preview: eligibility lists each gate it passed and stops at the first that failed, naming it', () => {
  const r = rule({ eligibility: { roles: ['customer'], stages: ['deliver'] }, conditions: { ctx: 'inDelivery', op: 'gt', value: 0 } })
  const ok = eligibility(r, { ...base, ctx: { ...base.ctx, stage: 'deliver', inDelivery: 1 } })
  assert.equal(ok.eligible, true)
  assert.ok(ok.checks.some((c) => c.test.startsWith('audience: role') && c.pass) && ok.checks.some((c) => c.test.startsWith('audience: stage') && c.pass))
  assert.ok(ok.checks.some((c) => c.test === 'context inDelivery gt 0' && c.pass && c.actual === 1))
  const no = eligibility(r, { ...base, ctx: { ...base.ctx, stage: 'discover' } })
  assert.equal(no.reason, 'audience: stage not targeted')
  assert.equal(no.checks.at(-1)?.pass, false); assert.equal(no.checks.at(-1)?.actual, 'discover')
})
test('placement: explicit placement wins; legacy rules derive next_action / content from the action type', () => {
  assert.equal(placementOf(rule({ placement: 'banner' })), 'banner')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'show_next_action' } })), 'next_action')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'show_corrective_action' } })), 'next_action')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'show_content' } })), 'content')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'show_engagement', templateKey: 't' } })), 'card')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'notify_reviewer' } })), null, 'notifications are not shown in a placement')
  assert.equal(placementOf(rule({ placement: null, action: { type: 'send_email' } })), null)
  for (const r of RULES as unknown as Rule[]) assert.ok([null, 'next_action', 'content'].includes(placementOf({ ...r, placement: null })), r.ruleId)
})

// ---------- requirement 1: frequency controls
test('frequency: cap per window counts only selections inside the window', () => {
  const f = { cap: 2, windowHours: 24 }
  assert.equal(frequencyBlock(f, 'r', { now: NOW, exposure: { r: { selectedAt: [hoursAgo(1), hoursAgo(30)], impressions: 0, dismissed: false } } }), null)
  assert.match(frequencyBlock(f, 'r', { now: NOW, exposure: { r: { selectedAt: [hoursAgo(1), hoursAgo(2)], impressions: 0, dismissed: false } } })!, /frequency cap 2\/24h/)
})
test('frequency: cooldown, max impressions and suppress-after-dismiss each block with their own reason', () => {
  assert.match(frequencyBlock({ cap: 99, windowHours: 24, cooldownHours: 6 }, 'r', { now: NOW, exposure: { r: { selectedAt: [hoursAgo(2)], impressions: 0, dismissed: false } } })!, /cooldown 6h/)
  assert.equal(frequencyBlock({ cap: 99, windowHours: 24, cooldownHours: 6 }, 'r', { now: NOW, exposure: { r: { selectedAt: [hoursAgo(7)], impressions: 0, dismissed: false } } }), null)
  assert.match(frequencyBlock({ cap: 99, windowHours: 24, maxImpressions: 3 }, 'r', { now: NOW, exposure: { r: { selectedAt: [], impressions: 3, dismissed: false } } })!, /max impressions 3/)
  assert.match(frequencyBlock({ cap: 99, windowHours: 24, suppressAfterDismiss: true }, 'r', { now: NOW, exposure: { r: { selectedAt: [], impressions: 1, dismissed: true } } })!, /dismissed/)
  assert.equal(frequencyBlock({ cap: 99, windowHours: 24 }, 'r', { now: NOW, exposure: { r: { selectedAt: [], impressions: 1, dismissed: true } } }), null, 'dismissal only suppresses when configured')
})
test('frequency: legacy history count still applies when no exposure is given', () => {
  assert.match(frequencyBlock({ cap: 1, windowHours: 24 }, 'r', { history: { r: 1 } })!, /cap 1\/24h/)
  assert.equal(frequencyBlock(null, 'r', { history: { r: 99 } }), null)
})
test('frequency: a capped rule falls through to the next eligible rule in the same placement', () => {
  const d = decide({ ...base, now: NOW, rules: [rule({ ruleId: 'a', priority: 50, frequency: { cap: 1, windowHours: 24 } }), rule({ ruleId: 'b', priority: 10 })], exposure: { a: { selectedAt: [hoursAgo(1)], impressions: 1, dismissed: false } } })
  assert.equal(d?.rule?.ruleId, 'b'); assert.match(d!.evaluated.find((e) => e.ruleId === 'a')!.reason, /frequency cap/)
})

// ---------- requirement 3: behavioural rules need consent
test('consent gate: a behavioural rule is ineligible without performance consent, eligible with it', () => {
  const r = rule({ ruleId: 'web', eligibility: { consent: 'performance' }, conditions: { ctx: 'recentAssets', op: 'includes', value: 'objective_migrate-platform' } })
  const no = decide({ ...base, rules: [r], ctx: { ...base.ctx, consentPerformance: false, recentAssets: ['objective_migrate-platform'] } })
  assert.equal(no?.outcome, 'default'); assert.equal(no?.evaluated[0].reason, 'consent: behavioural data not permitted')
  const yes = decide({ ...base, rules: [r], ctx: { ...base.ctx, consentPerformance: true, recentAssets: ['objective_migrate-platform'] } })
  assert.equal(yes?.rule?.ruleId, 'web')
})
test('consent mirror: same cookie format and rules as the website (current policy, 6 months, performance=1)', () => {
  const at = new Date().toISOString()
  const good = encodeConsent({ pol: PORTAL_COOKIE_POLICY.pol, ver: PORTAL_COOKIE_POLICY.ver, at, choices: { functional: false, performance: true, targeting: false } })
  assert.match(good, /^v=1&pol=POL-COOKIE&ver=0\.2&at=.+&functional=0&performance=1&targeting=0$/)
  assert.equal(performanceGranted(good), true)
  assert.equal(performanceGranted(encodeURIComponent(good)), true, 'URL-encoded cookie value')
  assert.equal(performanceGranted(good.replace('performance=1', 'performance=0')), false, 'refused / withdrawn')
  assert.equal(performanceGranted(good.replace('ver=0.2', 'ver=0.1')), false, 'older policy version')
  assert.equal(performanceGranted(good.replace('pol=POL-COOKIE', 'pol=OTHER')), false, 'another policy')
  assert.equal(performanceGranted(encodeConsent({ pol: 'POL-COOKIE', ver: '0.2', at: new Date(Date.now() - 200 * 86400000).toISOString(), choices: { performance: true } })), false, 'older than 6 months')
  assert.equal(performanceGranted(undefined), false); assert.equal(performanceGranted('garbage'), false); assert.equal(performanceGranted(good, null), false, 'no current policy: fail closed')
  assert.equal(decodeConsent(good)?.choices['strictly-necessary'], undefined, 'strictly necessary is never stored')
})

// ---------- requirement 2: persona experience
const facts = (o: Partial<ExperienceFacts> = {}): ExperienceFacts => ({ activeJourneys: 1, incompleteDiscovery: true, pendingReviews: 0, delayedMilestones: 0, approvedAwaitingAcceptance: 0, stages: ['discover'], hasMilestones: true, hasOutcomes: true, hasProposals: true, ...o })
test('persona experience: six personas get six different module sets and emphases from the same facts', () => {
  const roles = [['prospect'], ['customer'], ['gainsight_ae'], ['consultant'], ['partner'], ['approver']]
  const exps = roles.map((r) => experienceFor(r, facts())!)
  assert.deepEqual(exps.map((e) => e.persona), ['prospect', 'customer', 'gainsight_ae', 'consultant', 'partner', 'approver'])
  assert.equal(new Set(exps.map((e) => e.modules.join(','))).size, 6, 'module sets differ')
  assert.equal(new Set(exps.map((e) => e.headline)).size, 6, 'headlines differ')
  assert.deepEqual(exps[0].modules[0], 'readiness'); assert.equal(exps[3].modules[0], 'assist-queue'); assert.equal(exps[5].modules[0], 'review-queue'); assert.equal(exps[2].modules[0], 'catalogue')
  assert.ok(!exps[4].modules.includes('proposals'), 'partner never gets proposals or pricing')
  assert.deepEqual(exps[5].emphasis, ['approve']); assert.deepEqual(exps[1].emphasis, ['approve', 'deliver', 'measure'])
})
test('persona experience: authorised facts reorder and drop modules (no empty chrome)', () => {
  assert.equal(experienceFor(['customer'], facts({ delayedMilestones: 2 }))!.modules[0], 'milestones')
  assert.equal(experienceFor(['customer'], facts({ delayedMilestones: 2, approvedAwaitingAcceptance: 1 }))!.modules[0], 'proposals')
  assert.ok(!experienceFor(['customer'], facts({ hasOutcomes: false }))!.modules.includes('outcomes'))
  assert.equal(experienceFor(['prospect'], facts({ incompleteDiscovery: false }))!.modules.at(-1), 'readiness')
  assert.equal(personaOf(['customer', 'approver']), 'approver'); assert.equal(personaOf(['unknown']), null); assert.equal(experienceFor([], facts()), null)
})
test('persona experience: emphasised stages first, order stable within a group, marked focus', () => {
  const r = emphasise([{ id: 1, stage: 'discover' }, { id: 2, stage: 'deliver' }, { id: 3, stage: 'approve' }, { id: 4, stage: 'deliver' }], ['approve', 'deliver'])
  assert.deepEqual(r.map((x) => x.id), [3, 2, 4, 1]); assert.deepEqual(r.map((x) => x.focus), [true, true, true, false])
})

// ---------- requirement 5: multichannel boundaries
const self = { id: 'u1', name: 'Sam', role: 'self' as const }, cora = { id: 'c1', name: 'Cora', role: 'consultant' as const }
const policy = (o: Partial<PolicyInput> = {}): PolicyInput => ({ event: 'help_requested', journeyId: 'j1', ruleId: 'help-request-route', ruleVersion: 2, periodKey: '2026-12-30', authorised: true, self, consultants: [cora], aes: [],
  prefs: { serviceEmail: false }, sentInWindow: {}, cap: { max: 3, windowHours: 168 },
  templates: [{ channel: 'portal', templateKey: 'ack', purpose: 'transactional', audience: 'self' }, { channel: 'in_app', templateKey: 'notice', purpose: 'transactional', audience: 'self' },
    { channel: 'internal', templateKey: 'consultant', purpose: 'transactional', audience: 'consultant' }, { channel: 'internal', templateKey: 'ae', purpose: 'transactional', audience: 'gainsight_ae' },
    { channel: 'email', templateKey: 'email', purpose: 'service', audience: 'self' }], ...o })
const by = (ds: ReturnType<typeof planDelivery>, t: string) => ds.find((d) => d.templateKey === t)!
test('multichannel: one event fans out per channel; email is suppressed without the service-email preference', () => {
  const ds = planDelivery(policy())
  assert.equal(by(ds, 'ack').status, 'delivered'); assert.equal(by(ds, 'notice').status, 'delivered'); assert.equal(by(ds, 'consultant').status, 'delivered'); assert.equal(by(ds, 'consultant').recipient?.id, 'c1')
  assert.equal(by(ds, 'email').status, 'suppressed'); assert.match(by(ds, 'email').reason, /no consent/)
  assert.equal(by(ds, 'ae').status, 'suppressed'); assert.match(by(ds, 'ae').reason, /no authorised recipient/)
})
test('multichannel: with the preference on, email is a preview only (no real send)', () => {
  const e = by(planDelivery(policy({ prefs: { serviceEmail: true } })), 'email')
  assert.equal(e.status, 'previewed'); assert.match(e.reason, /preview only/)
})
test('multichannel: marketing email needs explicit marketing consent even with service email on', () => {
  const ds = planDelivery(policy({ prefs: { serviceEmail: true }, templates: [{ channel: 'email', templateKey: 'mk', purpose: 'marketing', audience: 'self' }] }))
  assert.equal(ds[0].status, 'suppressed'); assert.match(ds[0].reason, /marketing/)
})
test('multichannel: unauthorised → nothing decided or recorded; suppression and frequency cap are recorded with reasons', () => {
  assert.deepEqual(planDelivery(policy({ authorised: false })), [])
  assert.ok(planDelivery(policy({ suppressedBecause: 'journey is closed' })).every((d) => d.status === 'suppressed'))
  const capped = planDelivery(policy({ sentInWindow: { 'internal:c1': 3 } }))
  assert.equal(by(capped, 'consultant').status, 'suppressed'); assert.match(by(capped, 'consultant').reason, /frequency cap 3\/168h/); assert.equal(by(capped, 'ack').status, 'delivered')
  const none = planDelivery(policy({ consultants: [] }))
  assert.equal(by(none, 'consultant').status, 'suppressed'); assert.equal(by(none, 'consultant').recipient, null)
})
test('multichannel: dedupe keys are per event, journey, rule, template, channel, recipient and period; suppressed keys never block a later delivery', () => {
  const ds = planDelivery(policy())
  assert.equal(new Set(ds.map((d) => d.dedupeKey)).size, ds.length)
  const twoNone = planDelivery(policy({ consultants: [] })).filter((d) => d.recipient === null)
  assert.equal(twoNone.length, 2); assert.notEqual(twoNone[0].dedupeKey, twoNone[1].dedupeKey, 'two suppressed records without a recipient do not collide')
  assert.equal(by(ds, 'consultant').dedupeKey, 'help_requested:j1:help-request-route:consultant:internal:c1:2026-12-30')
  assert.equal(by(planDelivery(policy()), 'consultant').dedupeKey, by(ds, 'consultant').dedupeKey, 'same day: same key (database refuses the repeat)')
  assert.notEqual(by(planDelivery(policy({ periodKey: '2026-12-31' })), 'consultant').dedupeKey, by(ds, 'consultant').dedupeKey)
  const supp = by(ds, 'email').dedupeKey, prev = by(planDelivery(policy({ prefs: { serviceEmail: true } })), 'email').dedupeKey
  assert.ok(supp.endsWith(':s:no-consent') && !prev.includes(':s:'))
})

// ---------- requirement 1/4: configuration validates in Payload (no code change needed, malformed values refused)
test('payload validators: every M10 rule and in-app template is valid configuration', () => {
  for (const r of M10_RULES as Record<string, unknown>[]) {
    assert.equal(validators.action(r.action), true, `${r.ruleId} action`)
    assert.equal(validators.condition(r.conditions), true, `${r.ruleId} conditions`)
    assert.equal(validators.eligibility(r.eligibility), true, `${r.ruleId} eligibility`)
    assert.equal(validators.frequency(r.frequency), true, `${r.ruleId} frequency`)
  }
  for (const t of IN_APP_TEMPLATES as Record<string, unknown>[]) { assert.equal(validators.steps(t.steps), true, `${t.key} steps`); assert.equal(validators.ctaHref(t.ctaHref), true, `${t.key} href`) }
  assert.equal(new Set(ENGAGEMENT_TEMPLATES.map((t) => t.key)).size, ENGAGEMENT_TEMPLATES.length, 'template keys unique')
  assert.equal(new Set([...RULES, ...M10_RULES].map((r) => r.ruleId)).size, RULES.length + M10_RULES.length, 'rule ids unique')
})
test('payload validators: malformed frequency, eligibility, steps and CTA links are refused', () => {
  assert.notEqual(validators.frequency({ cap: 0, windowHours: 24 }), true)
  assert.notEqual(validators.frequency({ cap: 1, windowHours: 24, every: 'day' }), true)
  assert.notEqual(validators.eligibility({ roles: ['customer'], consent: 'marketing' }), true)
  assert.notEqual(validators.steps([{ key: 'a', label: 'A', done: { ctx: 'x', op: 'drop table' } }]), true)
  assert.notEqual(validators.ctaHref('https://evil.example/x'), true); assert.notEqual(validators.ctaHref('//evil.example'), true); assert.notEqual(validators.ctaHref('javascript:alert(1)'), true)
  assert.notEqual(validators.action({ type: 'show_engagement', templateKey: 't', placement: 'popup' }), true)
})
