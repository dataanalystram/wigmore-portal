/** Unit tests: pure engine modules, validator, auth mapping. Run: npx tsx --test scripts/unit-test.ts */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, specificity } from '../src/engine/conditions'
import { progress, step, summarize, validateAnswer, visibleQuestions } from '../src/engine/discovery'
import { decide, eligibility, rank, NEUTRAL_DEFAULT, type Rule } from '../src/engine/decision'
import { buildRoadmap, recommend, type Pathway } from '../src/engine/recommend'
import { canonical, fingerprint, priceDraft, transition, TERMINAL, type CommercialAction, type ProposalStatus } from '../src/engine/commercial'
import { isDelayed, outcomeProgress, outcomeScale } from '../src/engine/outcomes'
import { safeParse, v, MAX_BODY_BYTES } from '../src/lib/validate'
import { mapRoles } from '../src/auth/keycloak'
import { classifyText } from '../src/integration/local'
import { clientKey, rateLimited, __resetRateLimits } from '../src/lib/publicRateLimit'
import { QUESTION_SETS, PATHWAYS, OBJECTIVES, RULES } from '../src/seed/config-data'
import type { QuestionSet } from '../src/engine/types'

const edu = QUESTION_SETS.find((q) => q.key === 'education') as unknown as QuestionSet
const mig = QUESTION_SETS.find((q) => q.key === 'cs-migration') as unknown as QuestionSet
const A = (value: unknown) => ({ state: 'answered' as const, value: value as never })

// ---------- question branching
test('branching: no platform shows implementation questions only', () => {
  const ids = visibleQuestions(edu, { lms_status: A('none') }).map((q) => q.qid)
  assert.ok(ids.includes('training_today') && ids.includes('content_readiness'))
  assert.ok(!ids.includes('skilljar_issue') && !ids.includes('other_platform'))
})
test('branching: Skilljar shows optimisation questions only', () => {
  const ids = visibleQuestions(edu, { lms_status: A('skilljar') }).map((q) => q.qid)
  assert.ok(ids.includes('skilljar_issue') && ids.includes('completion_rate') && !ids.includes('training_today'))
})
test('branching: other platform shows migration questions and shared audiences', () => {
  const ids = visibleQuestions(edu, { lms_status: A('other') }).map((q) => q.qid)
  assert.ok(ids.includes('other_platform') && ids.includes('migrate_content') && ids.includes('audiences'))
})
test('branching: unknown LMS shows no branch, only common questions', () => {
  const ids = visibleQuestions(edu, { lms_status: { state: 'unknown', value: null } }).map((q) => q.qid)
  assert.deepEqual(ids, ['lms_status', 'success_metric', 'blockers', 'target_date'])
})
test('branching: answers on a hidden branch do not keep it visible', () => {
  const ids = visibleQuestions(edu, { lms_status: A('none'), skilljar_issue: A(['completion']) }).map((q) => q.qid)
  assert.ok(!ids.includes('skilljar_issue'))
})
test('branching: migration destination undecided asks capabilities, not object mapping', () => {
  const ids = visibleQuestions(mig, { current_platform: A('churnzero'), destination: A('undecided') }).map((q) => q.qid)
  assert.ok(ids.includes('destination_needs') && !ids.includes('data_objects'))
})
test('navigation: next and prev follow the visible order', () => {
  const ans = { lms_status: A('skilljar') }
  assert.equal(step(edu, ans, 'lms_status', 'next')?.qid, 'skilljar_issue')
  assert.equal(step(edu, ans, 'skilljar_issue', 'prev')?.qid, 'lms_status')
  assert.equal(step(edu, {}, null, 'next')?.qid, 'lms_status')
})
test('progress: required missing listed; complete when all required answered or unknown', () => {
  const p = progress(edu, { lms_status: { state: 'unknown', value: null } })
  assert.equal(p.complete, false); assert.ok(p.requiredMissing.includes('success_metric'))
  const done = progress(edu, { lms_status: { state: 'unknown', value: null }, success_metric: { state: 'unknown', value: null }, target_date: { state: 'unknown', value: null } })
  assert.equal(done.complete, true)
})
test('summary: unknown answers appear as missing with their assumption; readiness gaps found', () => {
  const s = summarize(edu, { lms_status: A('none'), content_readiness: A('partial'), success_metric: { state: 'unknown', value: null } })
  assert.ok(s.missing.some((m) => m.qid === 'success_metric'))
  assert.ok(s.assumptions.includes('Success measure to be agreed during scoping.'))
  assert.equal(s.readinessGaps.length, 1)
  assert.equal(s.groups.systems[0].answer, 'No, not yet')
})

// ---------- validation
const q = (qid: string) => edu.questions.find((x) => x.qid === qid)!
test('validation: single choice must be a listed option', () => {
  assert.equal(validateAnswer(q('lms_status'), { state: 'answered', value: 'moodle' }).ok, false)
  assert.equal(validateAnswer(q('lms_status'), { state: 'answered', value: 'skilljar' }).ok, true)
})
test('validation: number range and type', () => {
  assert.equal(validateAnswer(q('completion_rate'), { state: 'answered', value: 'abc' }).ok, false)
  assert.equal(validateAnswer(q('completion_rate'), { state: 'answered', value: 120 }).ok, false)
  const r = validateAnswer(q('completion_rate'), { state: 'answered', value: '42' })
  assert.ok(r.ok && r.answer.value === 42)
})
test('validation: multi dedupes and rejects unknown options', () => {
  assert.equal(validateAnswer(q('audiences'), { state: 'answered', value: ['customers', 'aliens'] }).ok, false)
  const r = validateAnswer(q('audiences'), { state: 'answered', value: ['customers', 'customers'] })
  assert.ok(r.ok && (r.answer.value as string[]).length === 1)
  assert.equal(validateAnswer(q('audiences'), { state: 'answered', value: [] }).ok, false)
})
test('validation: date format and not-before-today', () => {
  assert.equal(validateAnswer(q('target_date'), { state: 'answered', value: '31/12/2027' }).ok, false)
  assert.equal(validateAnswer(q('target_date'), { state: 'answered', value: '2020-01-01' }).ok, false)
  assert.equal(validateAnswer(q('target_date'), { state: 'answered', value: '2099-01-01' }).ok, true)
})
test('validation: text length; unknown allowed; not-applicable refused when not allowed', () => {
  assert.equal(validateAnswer(q('other_platform'), { state: 'answered', value: 'x'.repeat(81) }).ok, false)
  assert.equal(validateAnswer(q('lms_status'), { state: 'unknown' }).ok, true)
  assert.equal(validateAnswer(q('lms_status'), { state: 'not_applicable' }).ok, false)
})

// ---------- conditions + rule evaluation, eligibility, ranking, fallback
test('conditions: all/any/not, ctx, unknown ops fail closed', () => {
  const ans = { a: A('x'), n: A(5), m: A(['p']) }
  assert.ok(evaluate({ all: [{ q: 'a', op: 'eq', value: 'x' }, { not: { q: 'n', op: 'lt', value: 3 } }] }, ans))
  assert.ok(evaluate({ any: [{ q: 'a', op: 'eq', value: 'y' }, { q: 'm', op: 'includes', value: 'p' }] }, ans))
  assert.ok(evaluate({ ctx: 'stage', op: 'in', value: ['discover'] }, {}, { stage: 'discover' }))
  assert.equal(evaluate({ q: 'a', op: 'bogus' as never, value: 'x' }, ans), false)
  assert.equal(evaluate({ q: 'missing', op: 'eq', value: 'x' }, ans), false)
  assert.equal(specificity({ all: [{ q: 'a', op: 'eq' }, { q: 'b', op: 'eq' }] }), 2)
})
const rule = (over: Partial<Rule>): Rule => ({ ruleId: 'r', name: 'r', version: 1, status: 'published', trigger: 'portal_visit', priority: 10, action: { type: 'show_next_action', label: 'x' }, channel: 'portal', ...over })
test('eligibility: drafts, disabled, dates, audience, frequency cap', () => {
  const base = { trigger: 'portal_visit' as const, authorized: true, ctx: { roles: ['customer'] }, rules: [] }
  assert.equal(eligibility(rule({ status: 'draft' }), base).eligible, false)
  assert.equal(eligibility(rule({ status: 'draft' }), { ...base, includeDrafts: true }).eligible, true)
  assert.equal(eligibility(rule({ status: 'disabled' }), base).eligible, false)
  assert.equal(eligibility(rule({ effectiveTo: '2000-01-01' }), base).eligible, false)
  assert.equal(eligibility(rule({ eligibility: { roles: ['approver'] } }), base).eligible, false)
  assert.equal(eligibility(rule({ frequency: { cap: 1, windowHours: 24 } }), { ...base, history: { r: 1 } }).eligible, false)
  assert.equal(eligibility(rule({ action: { type: 'grant_access' as never } }), base).eligible, false)
})
test('ranking: priority, then specificity, then ruleId (deterministic)', () => {
  const r = rank([rule({ ruleId: 'b', priority: 5 }), rule({ ruleId: 'a', priority: 5 }), rule({ ruleId: 'c', priority: 5, conditions: { ctx: 'x', op: 'exists' } }), rule({ ruleId: 'z', priority: 9 })])
  assert.deepEqual(r.map((x) => x.ruleId), ['z', 'c', 'a', 'b'])
})
test('decide: unauthorised context returns no decision (rules never override auth)', () => {
  assert.equal(decide({ trigger: 'portal_visit', authorized: false, ctx: {}, rules: [rule({})] }), null)
})
test('decide: fallback when conditions unmet; neutral default when nothing applies', () => {
  const seeded = RULES.map((r) => ({ ...r, version: 1, status: 'published' })) as unknown as Rule[]
  const d = decide({ trigger: 'answer_saved', authorized: true, ctx: { roles: ['customer'] }, answers: { lms_status: { state: 'unknown', value: null } }, rules: seeded })!
  assert.equal(d.outcome, 'fallback'); assert.equal(d.rule?.ruleId, 'skilljar-optimisation-guide'); assert.equal(d.action.contentKey, 'which-platform')
  const s = decide({ trigger: 'answer_saved', authorized: true, ctx: {}, answers: { lms_status: A('skilljar') }, rules: seeded })!
  assert.equal(s.outcome, 'selected'); assert.equal(s.action.contentKey, 'skilljar-optimisation-guide')
  const n = decide({ trigger: 'outcome_recorded', authorized: true, ctx: {}, rules: [] })!
  assert.equal(n.outcome, 'default'); assert.deepEqual(n.action, NEUTRAL_DEFAULT)
})
test('decide: returning customer gets resume, prospect first visit gets objective picker', () => {
  const seeded = RULES.map((r) => ({ ...r, version: 1, status: 'published' })) as unknown as Rule[]
  assert.equal(decide({ trigger: 'portal_visit', authorized: true, ctx: { roles: ['customer'], activeJourneys: 1, incompleteDiscovery: true }, rules: seeded })!.rule?.ruleId, 'resume-assessment')
  assert.equal(decide({ trigger: 'portal_visit', authorized: true, ctx: { roles: ['prospect'], activeJourneys: 0 }, rules: seeded })!.rule?.ruleId, 'first-visit-objective-picker')
})

// ---------- recommendations (two contrasting objectives on one engine)
const pws = PATHWAYS as unknown as Pathway[]
test('recommend: education branches map to three different pathways', () => {
  assert.equal(recommend('improve-education', pws, { lms_status: A('none') }).primary?.key, 'edu-new-academy')
  assert.equal(recommend('improve-education', pws, { lms_status: A('skilljar') }).primary?.key, 'edu-skilljar-health')
  assert.equal(recommend('improve-education', pws, { lms_status: A('other') }).primary?.key, 'edu-lms-migration')
})
test('recommend: migration and retention use the same engine', () => {
  assert.equal(recommend('migrate-platform', pws, { destination: A('gainsight') }).primary?.key, 'cs-migration-gainsight')
  assert.equal(recommend('migrate-platform', pws, { destination: A('undecided') }).primary?.key, 'cs-platform-selection')
  assert.equal(recommend('reduce-churn', pws, { visibility: A('none') }).primary?.key, 'retention-health')
})
test('recommend: insufficient evidence routes to a consultant; unknown required answers need validation', () => {
  const r = recommend('improve-education', pws, { lms_status: { state: 'unknown', value: null } })
  assert.equal(r.primary, null); assert.equal(r.confidence, 'insufficient_evidence'); assert.equal(r.source, 'seeded-deterministic')
  const v2 = recommend('improve-education', pws, { lms_status: A('none'), audiences: { state: 'unknown', value: null } })
  assert.equal(v2.confidence, 'needs_validation'); assert.ok(v2.unresolved.includes('audiences'))
})
test('roadmap: stages are sequential with cumulative effort', () => {
  const rm = buildRoadmap(pws[0], new Date('2027-01-04T00:00:00Z'))
  assert.equal(rm.totalEffortDays, 55); assert.equal(rm.stages[0].start, '2027-01-04'); assert.equal(rm.stages[1].start, rm.stages[0].end)
})

// ---------- commercial status transitions
test('commercial: valid path draft → in_review → approved → accepted', () => {
  assert.deepEqual(transition('draft', 'submit', ['author']), { ok: true, to: 'in_review' })
  assert.deepEqual(transition('in_review', 'approve', ['approver']), { ok: true, to: 'approved' })
  assert.deepEqual(transition('approved', 'accept', ['customer']), { ok: true, to: 'accepted' })
})
test('commercial: unauthorised and invalid transitions refused', () => {
  assert.equal(transition('in_review', 'approve', ['author', 'customer']).ok, false)
  assert.equal(transition('in_review', 'approve', ['approver'], { isVersionAuthor: true }).ok, false)
  assert.equal(transition('approved', 'revise', ['author']).ok, false)
  assert.equal(transition('draft', 'approve', ['approver']).ok, false)
  assert.equal(transition('accepted', 'withdraw', ['author']).ok, false)
})
test('commercial: every state × action pair matches the documented state machine (docs/WORKFLOW.md §4)', () => {
  const S: ProposalStatus[] = ['draft', 'in_review', 'changes_requested', 'approved', 'accepted', 'withdrawn', 'rejected']
  const A: [CommercialAction, 'author' | 'approver' | 'customer'][] = [['submit', 'author'], ['approve', 'approver'], ['request_changes', 'approver'], ['reject', 'approver'], ['revise', 'author'], ['accept', 'customer'], ['withdraw', 'author']]
  const allowed: Record<string, string> = { 'draft:submit': 'in_review', 'changes_requested:submit': 'in_review', 'in_review:approve': 'approved', 'in_review:request_changes': 'changes_requested', 'in_review:reject': 'rejected',
    'draft:revise': 'draft', 'changes_requested:revise': 'draft', 'approved:accept': 'accepted', 'draft:withdraw': 'withdrawn', 'in_review:withdraw': 'withdrawn', 'changes_requested:withdraw': 'withdrawn' }
  for (const st of S) for (const [ac, cap] of A) {
    const r = transition(st, ac, [cap]); const want = allowed[`${st}:${ac}`]
    if (want) assert.deepEqual(r, { ok: true, to: want }, `${st} --${ac}--> ${want}`)
    else assert.equal(r.ok, false, `${st} --${ac}--> must be refused`)
  }
  for (const st of TERMINAL) for (const [ac, cap] of A) assert.equal(transition(st, ac, [cap]).ok, false, `terminal ${st} refuses ${ac}`)
  assert.equal(transition('in_review', 'reject', ['author', 'customer']).ok, false, 'only approvers decline')
  assert.equal(transition('in_review', 'reject', ['approver'], { isVersionAuthor: true }).ok, false, 'no declining your own version')
})
test('commercial: fingerprint is order-independent; pricing only for fictional packages', () => {
  assert.equal(fingerprint({ a: 1, b: [1, { c: 2, d: 3 }] }), fingerprint({ b: [1, { d: 3, c: 2 }], a: 1 }))
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }))
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}')
  const p = priceDraft({ key: 'k', name: 'n', fictional: true, lines: [{ activity: 'x', days: 2, dayRateEur: 1000 }] })
  assert.equal(p.totalEur, 2000); assert.equal(p.fictional, true); assert.match(p.label, /FICTIONAL/)
  assert.throws(() => priceDraft({ key: 'k', name: 'n', fictional: false as never, lines: [] }))
})

// ---------- outcome calculations
test('outcomes: not measured, on track, met, regressed, decreasing metric', () => {
  assert.deepEqual(outcomeProgress({ baseline: 86, target: 91, actual: null, direction: 'increase' }), { progress: null, status: 'not_measured' })
  assert.equal(outcomeProgress({ baseline: 86, target: 91, actual: 88.5, direction: 'increase', periodEnd: '2099-01-01' }).status, 'on_track')
  assert.equal(outcomeProgress({ baseline: 86, target: 91, actual: 92, direction: 'increase' }).status, 'met')
  assert.equal(outcomeProgress({ baseline: 86, target: 91, actual: 80, direction: 'increase' }).status, 'regressed')
  const dec = outcomeProgress({ baseline: 30, target: 20, actual: 25, direction: 'decrease', periodEnd: '2099-01-01' })
  assert.equal(dec.progress, 0.5); assert.equal(dec.status, 'on_track')
  assert.equal(isDelayed({ status: 'planned', due_date: '2000-01-01' }), true)
  assert.equal(isDelayed({ status: 'done', due_date: '2000-01-01' }), false)
})

test('outcomes: meter scale shows beyond-target and below-baseline results instead of clamping at 100 %', () => {
  const beyond = outcomeScale({ baseline: 7, target: 30, actual: 89, direction: 'increase' })
  assert.equal(beyond.exceeded, true); assert.ok(beyond.targetAt < 0.3 && beyond.targetAt > 0.27, `target marker at ${beyond.targetAt}`); assert.equal(beyond.actualAt, 1)
  const met = outcomeScale({ baseline: 30, target: 20, actual: 20, direction: 'decrease' })
  assert.equal(met.exceeded, false); assert.equal(met.targetAt, 1); assert.equal(met.actualAt, 1)
  const worse = outcomeScale({ baseline: 86, target: 91, actual: 81, direction: 'increase' })
  assert.equal(worse.belowBaseline, true); assert.equal(worse.actualAt, 0); assert.equal(worse.baselineAt, 0.5)
  assert.equal(outcomeScale({ baseline: 1, target: 2, actual: null, direction: 'increase' }).actualAt, null)
})

// ---------- validator (API boundary)
test('validator: strict objects reject unknown keys (mass assignment)', () => {
  const s = v.object({ qid: v.string({ max: 10 }) })
  assert.equal(safeParse(s, { qid: 'a', org_id: 'x' }).success, false)
  assert.equal(safeParse(s, {}).success, false)
  assert.equal(safeParse(s, { qid: 'a' }).success, true)
})
test('validator: arrays are length-checked before elements (no blow-up on oversized input)', () => {
  let visited = 0
  const item = { parse: (x: unknown) => { visited++; return x } }
  const r = safeParse(v.array(item, { max: 3 }), new Array(1_000_000).fill('x'))
  assert.equal(r.success, false); assert.equal(visited, 0)
  assert.ok(MAX_BODY_BYTES <= 16384)
})
test('validator: enum, number bounds, uuid, union, optional', () => {
  assert.equal(safeParse(v.enum(['a', 'b'] as const), 'c').success, false)
  assert.equal(safeParse(v.number({ max: 5 }), 6).success, false)
  assert.equal(safeParse(v.number(), Infinity).success, false)
  assert.equal(safeParse(v.uuid(), 'not-a-uuid').success, false)
  assert.equal(safeParse(v.union([v.number(), v.literalNull()]), null).success, true)
  assert.equal(safeParse(v.object({ a: v.optional(v.boolean()) }), {}).success, true)
})

// ---------- auth, classification, rate limit
test('auth: Keycloak realm roles map to portal roles; unknown roles dropped', () => {
  assert.deepEqual(mapRoles(['portal-customer', 'portal-experience-admin', 'cms-admin', 'portal-root', 7]), ['customer', 'experience_admin'])
  assert.deepEqual(mapRoles(undefined), [])
})
test('classifier: free text maps deterministically to objectives', () => {
  const m = classifyText('We want to improve customer education and reduce onboarding time', OBJECTIVES)
  assert.ok(['improve-education', 'improve-onboarding'].includes(m[0].objectiveKey))
  assert.equal(classifyText('migrate from Totango', OBJECTIVES)[0].objectiveKey, 'migrate-platform')
  assert.equal(classifyText('zzz qqq', OBJECTIVES).length, 0)
})
test('rate limit: blocks after max within the window', () => {
  __resetRateLimits()
  for (let i = 0; i < 3; i++) assert.equal(rateLimited('k', 3, 1000, 1000 + i), false)
  assert.equal(rateLimited('k', 3, 1000, 1004), true)
  assert.equal(rateLimited('k', 3, 1000, 5000), false)
})
test('rate limit key: forwarding headers are ignored unless a trusted proxy is configured', () => {
  const h = (ip: string) => new Headers({ 'x-real-ip': ip, 'x-forwarded-for': `${ip}, 10.0.0.9` })
  // Default (no trusted proxy): spoofed headers cannot create new buckets.
  assert.equal(clientKey(h('203.0.113.1'), null, false), clientKey(h('203.0.113.2'), null, false))
  assert.equal(clientKey(new Headers(), null, false), clientKey(h('198.51.100.7'), null, false))
  // Behind a trusted proxy: x-real-ip, else the last x-forwarded-for hop (the one the proxy appended).
  assert.notEqual(clientKey(h('203.0.113.1'), null, true), clientKey(h('203.0.113.2'), null, true))
  const xffOnly = (s: string) => new Headers({ 'x-forwarded-for': s })
  assert.equal(clientKey(xffOnly('1.1.1.1, 10.0.0.9'), null, true), clientKey(xffOnly('2.2.2.2, 10.0.0.9'), null, true))
  // A signed-in principal is keyed by principal, whatever the headers say.
  assert.equal(clientKey(h('203.0.113.1'), 'dev:sam', false), clientKey(h('203.0.113.2'), 'dev:sam', true))
  assert.notEqual(clientKey(new Headers(), 'dev:sam', false), clientKey(new Headers(), 'dev:mara', false))
  assert.notEqual(clientKey(new Headers(), 'dev:sam', false), clientKey(new Headers(), null, false))
  // The flag defaults off.
  const prev = process.env.PORTAL_TRUSTED_PROXY; delete process.env.PORTAL_TRUSTED_PROXY
  assert.equal(clientKey(h('203.0.113.1')), clientKey(h('203.0.113.2')))
  if (prev !== undefined) process.env.PORTAL_TRUSTED_PROXY = prev
})
