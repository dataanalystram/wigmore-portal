/**
 * Experience API services: one function per business action. Each runs the decision pipeline of prompt §13:
 *   1 authorize (actor + RLS-scoped transaction)  2 resolve context  3-5 decide (pure engine)  6 deliver  7 log.
 * Every write for one action happens in ONE transaction (transactional consistency).
 */
import { decide, placementOf, type Action, type Decision, type Exposure, type Placement, type Rule, type Trigger } from '../engine/decision'
import { progress, step, summarize, validateAnswer, visibleQuestions } from '../engine/discovery'
import { buildRoadmap, type Pathway } from '../engine/recommend'
import { fingerprint, NEEDS_COMMENT, priceDraft, transition, type Capability, type ProposalStatus } from '../engine/commercial'
import { achievement, isDelayed, outcomeHistory, outcomeTransition, type ReviewRow, type VersionRow, type VersionView } from '../engine/outcomes'
import { emphasise, experienceFor } from '../engine/experience'
import { DEFAULT_TEMPLATE, journeyStages } from '../engine/journeyTemplate'
import { inAppNotices, selectEngagements } from './engagement'
import type { Answers, AnswerState, Ctx, QuestionSet } from '../engine/types'
import { localPorts } from '../integration/local'
import { routeCommercialReview, routeDiscoveryReview, routeOutcomeVerification } from './actions'
import * as cfg from './config'
import * as repo from './repo'
import { has, canAuthorProposal, canContribute, UUID, type Actor } from './types'
import type { Tx } from '../db/withActor'

export class HttpError extends Error { constructor(public status: number, message: string, public detail?: unknown) { super(message) } }
const NOT_AVAILABLE = () => new HttpError(404, 'This item is not available to you.')
const FORBIDDEN = (msg = 'You are not allowed to do this.') => new HttpError(403, msg)

export const journeyHref = (id: string) => `/workspace/journeys/${id}`
/**
 * Fill an action's link. {{journeyHref}}/{{resumeHref}} use the journey the decision was made for; {{delayedHref}}
 * and {{approvedHref}} name the journey the triggering fact belongs to, so a corrective or acceptance action never
 * links to a different journey that merely happens to be in focus.
 */
export function renderAction(a: Action, j?: { id: string } | null, refs: { delayed?: string | null; approved?: string | null } = {}): Action {
  if (!a.href) return a
  const href = a.href.replace('{{resumeHref}}', j ? `${journeyHref(j.id)}/discover` : '/workspace').replace('{{journeyHref}}', j ? journeyHref(j.id) : '/workspace')
    .replace('{{delayedHref}}', refs.delayed ? journeyHref(refs.delayed) : '/workspace').replace('{{approvedHref}}', refs.approved ? journeyHref(refs.approved) : '/workspace')
  return { ...a, href }
}

type Slot = Placement

/** Exposure per rule for frequency controls: per person when the rule says so, else per journey (or person without one). */
export async function exposureFor(t: Tx, a: Actor, journeyId: string | null, rules: Rule[]): Promise<Record<string, Exposure>> {
  if (!rules.some((r) => r.frequency)) return {}
  const rows = await repo.exposureRows(t, a.principalId, journeyId)
  const out: Record<string, Exposure> = {}
  for (const r of rules) {
    if (!r.frequency) continue
    const perUser = r.frequency.perUser || !journeyId
    const sel = rows.selected.filter((x) => x.rule_id === r.ruleId && (perUser ? x.actor === a.principalId : x.journey_id === journeyId))
    out[r.ruleId] = { selectedAt: sel.map((x) => x.at), impressions: rows.byRule[r.ruleId]?.impressions ?? 0, dismissed: rows.byRule[r.ruleId]?.dismissed ?? false }
  }
  return out
}

export type LoggedDecision = Decision & { correlationId: string | null }
/** Decide + log. Rules are filtered to the placement (slot), like PX/Pendo placements; the engine never sees data. */
export async function runDecision(t: Tx, a: Actor, trigger: Trigger, o: { journey?: repo.Journey | null; answers?: Answers; ctx?: Ctx; slot?: Slot; rules?: Rule[]; refs?: { delayed?: string | null; approved?: string | null } }): Promise<LoggedDecision | null> {
  let rules = o.rules ?? (await cfg.rules())
  if (o.slot) rules = rules.filter((r) => placementOf(r) === o.slot)
  const exposure = await exposureFor(t, a, o.journey?.id ?? null, rules)
  const d = decide({ trigger, authorized: true, ctx: { roles: a.roles, stage: o.journey?.stage, orgKind: o.journey?.org_kind, ...o.ctx }, answers: o.answers, rules, exposure })
  if (!d) return null
  d.action = renderAction(d.action, o.journey, o.refs)
  if (o.slot && o.slot !== 'next_action' && d.outcome === 'default') return { ...d, correlationId: null } // nothing configured for this placement: no log noise
  const correlationId = await repo.logDecision(t, a, o.journey?.org_id ?? null, o.journey?.id ?? null, { trigger, rule_id: d.rule?.ruleId ?? null, rule_version: d.rule?.version ?? null, outcome: d.outcome, action: d.action, reason: { reason: d.reason, slot: o.slot ?? null, evaluated: d.evaluated } })
  return { ...d, correlationId }
}

// ---------------------------------------------------------------- workspace overview (portal_visit)
export async function overview(a: Actor, opts: { consentPerformance?: boolean } = {}) {
  return repo.tx(a, async (t) => {
    const journeys = await repo.listJourneys(t)
    const active = journeys.filter((j) => j.status === 'active')
    const incomplete = active.find((j) => j.stage === 'discover')
    const pending = (await t.query(`SELECT count(*)::int AS n FROM portal.proposals WHERE status = 'in_review'`)).rows[0].n as number
    const ms = (await t.query(`SELECT m.*, j.objective_key FROM portal.milestones m JOIN portal.journeys j ON j.id = m.journey_id ORDER BY m.due_date`)).rows
    const delayed = ms.filter((m) => isDelayed({ status: m.status, due_date: m.due_date instanceof Date ? m.due_date.toISOString().slice(0, 10) : m.due_date }))
    // Approved versions waiting for this customer's acceptance (board 07: "Proposal approved → recipient authorised → show review / acceptance").
    const awaiting = has(a, 'customer', 'prospect') ? (await t.query(`SELECT journey_id FROM portal.proposals WHERE status = 'approved' AND org_id = ANY($1::uuid[]) ORDER BY updated_at DESC`, [a.orgIds])).rows : []
    const proposals = (await t.query(`SELECT p.id, p.status, p.current_version, p.journey_id, j.objective_key, j.objective_text FROM portal.proposals p JOIN portal.journeys j ON j.id = p.journey_id ORDER BY p.updated_at DESC LIMIT 10`)).rows
    const outcomes = (await t.query(`SELECT o.* FROM portal.outcomes o ORDER BY o.updated_at DESC LIMIT 6`)).rows
    // Behavioural context (M10, requirement 3): ONLY with current performance-cookie consent; otherwise not even read.
    const web = opts.consentPerformance ? await repo.behaviour(t, a.principalId) : []
    const webDays = new Set(web.filter((e) => e.event === 'web:page_view').map((e) => new Date(e.at).toISOString().slice(0, 10)))
    const behaviour = { consentPerformance: !!opts.consentPerformance, recentAssets: [...new Set(web.map((e) => e.asset_key).filter(Boolean))].slice(0, 20), returningVisit: webDays.size >= 2 || web.filter((e) => e.event === 'web:page_view').length >= 2 }
    const unread = (await repo.inbox(t, a)).filter((m) => m.status === 'delivered' && m.channel !== 'in_app').length
    const facts = { activeJourneys: active.length, incompleteDiscovery: !!incomplete, pendingReviews: has(a, 'approver') ? pending : 0, delayedMilestones: delayed.length, approvedAwaitingAcceptance: awaiting.length,
      stages: [...new Set(active.map((j) => j.stage))], hasMilestones: ms.length > 0, hasOutcomes: outcomes.length > 0, hasProposals: proposals.length > 0 && !has(a, 'partner') }
    const exp = experienceFor(a.roles, facts)
    const ctx = { activeJourneys: active.length, incompleteDiscovery: !!incomplete, pendingReviews: facts.pendingReviews, delayedMilestones: delayed.length, approvedAwaitingAcceptance: awaiting.length, objectiveKeys: active.map((j) => j.objective_key),
      journeysPastDiscovery: active.filter((j) => j.stage !== 'discover').length, proposalsAny: proposals.length, inDelivery: active.filter((j) => ['deliver', 'measure'].includes(j.stage)).length,
      view: 'overview', existingCustomer: has(a, 'customer'), unreadMessages: unread, modules: exp?.modules ?? [], persona: exp?.persona ?? null, ...behaviour }
    const delayedJ = delayed[0] ? journeys.find((j) => j.id === delayed[0].journey_id) ?? null : null
    const focus = incomplete ?? delayedJ ?? active[0] ?? null
    const refs = { delayed: delayedJ?.id ?? null, approved: awaiting[0]?.journey_id ?? null }
    const nextAction = await runDecision(t, a, 'portal_visit', { journey: incomplete ?? delayedJ, ctx, slot: 'next_action', refs })
    const content = await runDecision(t, a, 'portal_visit', { journey: focus, ctx, slot: 'content' })
    const engagements = await selectEngagements(t, a, 'portal_visit', { journey: focus, ctx, refs, placements: (['banner', 'notification', 'tooltip', 'checklist', 'card'] as const).filter((p) => (p !== 'checklist' || exp?.modules.includes('readiness')) && (p !== 'card' || exp?.modules.includes('resources'))) })
    const events = await repo.recentEvents(t, 10)
    const metrics = has(a, 'consultant', 'approver', 'gainsight_ae') ? await repo.pilotMetrics(t) : null
    // Consultants: help requests routed to them (internal notices) next to late milestones (assist queue).
    const assist = has(a, 'consultant') ? (await t.query(`SELECT e.id, e.subject, e.created_at, e.journey_id FROM portal.engagements e WHERE e.recipient = $1 AND e.channel = 'internal' AND e.template_key LIKE 'help-requested%' ORDER BY e.created_at DESC LIMIT 10`, [a.principalId])).rows : []
    const reviewQueue = has(a, 'approver') ? proposals.filter((p) => p.status === 'in_review') : []
    return { journeys: exp ? emphasise(journeys, exp.emphasis) : journeys.map((j) => ({ ...j, focus: false })), experience: exp, nextAction, content, engagements, events, proposals: has(a, 'partner') ? [] : proposals, milestones: ms.slice(0, 8), delayedCount: delayed.length, delayed: delayed.slice(0, 5), outcomes, metrics, assist, reviewQueue, behaviour }
  })
}

// ---------------------------------------------------------------- journeys
export async function startJourney(a: Actor, input: { objectiveKey: string; orgId?: string; text?: string | null }) {
  if (!canAuthorProposal(a)) throw FORBIDDEN('Your role cannot start a journey.')
  const obj = await cfg.objective(input.objectiveKey)
  if (!obj) throw new HttpError(422, 'Unknown objective.')
  const qs = await cfg.questionSet(obj.questionSetKey)
  if (!qs) throw new HttpError(422, 'This objective has no published question set yet.')
  const orgId = input.orgId ?? a.orgIds[0]
  if (!orgId || !a.orgIds.includes(orgId)) throw NOT_AVAILABLE()
  return repo.tx(a, async (t) => {
    const first = visibleQuestions(qs, {})[0]?.qid ?? null
    const id = await repo.createJourney(t, a, { orgId, objectiveKey: obj.key, objectiveText: input.text?.slice(0, 500) ?? null, qsKey: qs.key, qsVersion: qs.version, firstQid: first })
    const j = (await repo.getJourney(t, a, id))!
    await repo.audit(t, a, 'create', 'journey', id, 'allowed', orgId)
    await runDecision(t, a, 'objective_selected', { journey: j, slot: 'content' })
    return { id }
  })
}

export async function loadJourney(a: Actor, id: string, opts: { engagement?: boolean; consentPerformance?: boolean } = {}) {
  return repo.tx(a, async (t) => {
    const j = await repo.getJourney(t, a, id)
    if (!j) return null
    // In-app engagement on the journey page (reusable across journeys: the same templates, selected by stage).
    const engagements = opts.engagement ? await selectEngagements(t, a, 'portal_visit', { journey: j, ctx: { view: 'journey', consentPerformance: !!opts.consentPerformance }, placements: ['banner'] }) : []
    const notices = opts.engagement ? await inAppNotices(t, a, j.id) : []
    // One transaction = one client: its queries run one after another (pg forbids concurrent queries on a client).
    const [qs, obj] = await Promise.all([cfg.questionSet(j.question_set_key, j.question_set_version), cfg.objective(j.objective_key)])
    if (!qs) throw new HttpError(500, 'Pinned question set version is missing.')
    // M12: the objective's journey template names and explains the stages (the stage itself always comes from the journey).
    const template = (await cfg.journeyTemplate(obj?.journeyTemplateKey)) ?? DEFAULT_TEMPLATE
    const stages = journeyStages(template, j.stage)
    const answers = await repo.getAnswers(t, id)
    const rec = await repo.latestRecommendation(t, id), roadmap = await repo.latestRoadmap(t, id), proposal = await repo.proposalFor(t, id)
    const milestones = await repo.milestones(t, id), decisions = await repo.decisionLog(t, id), revs = await repo.revisions(t, id)
    // M11: each outcome with its version history, reviews and what this actor may do with it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const outcomes: (Record<string, any> & { history: VersionView[]; caps: { contributor: boolean; reviewer: boolean; authored: boolean } })[] = []
    for (const o of await repo.outcomes(t, id)) {
      const versions = (await t.query(`SELECT v.version, v.kind, v.actual, v.source, v.created_by, v.created_at, p.display_name AS by FROM portal.outcome_versions v LEFT JOIN portal.people_in_scope p ON p.id = v.created_by WHERE v.outcome_id = $1 ORDER BY v.version, v.id`, [o.id])).rows as VersionRow[]
      const reviews = (await t.query(`SELECT r.version, r.decision, r.reviewer, r.reason, r.at, p.display_name AS reviewer_name FROM portal.outcome_verifications r LEFT JOIN portal.people_in_scope p ON p.id = r.reviewer WHERE r.outcome_id = $1 ORDER BY r.at`, [o.id])).rows as ReviewRow[]
      outcomes.push({ ...o, history: outcomeHistory(versions, reviews), caps: await outcomeCaps(t, a, o) })
    }
    return { journey: j, objective: obj, template: { key: template.key, title: template.title }, stages, qs, answers, progress: progress(qs, answers), summary: summarize(qs, answers), recommendation: rec, roadmap, proposal, milestones, outcomes, decisions, revisions: revs, engagements, notices }
  })
}

const EDITABLE_STAGES = ['discover', 'clarify', 'recommend', 'validate']
export async function submitAnswer(a: Actor, journeyId: string, input: { qid: string; state: AnswerState; value?: unknown }) {
  if (!canContribute(a)) throw FORBIDDEN()
  return repo.tx(a, async (t) => {
    const j = await repo.getJourney(t, a, journeyId)
    if (!j) throw NOT_AVAILABLE()
    if (!EDITABLE_STAGES.includes(j.stage)) throw new HttpError(409, 'Answers are locked once a proposal is in review. Ask your consultant to reopen discovery.')
    const qs = (await cfg.questionSet(j.question_set_key, j.question_set_version)) as QuestionSet
    const before = await repo.getAnswers(t, j.id)
    const q = visibleQuestions(qs, before).find((x) => x.qid === input.qid)
    if (!q) throw new HttpError(422, 'This question does not apply to your earlier answers.')
    const v = validateAnswer(q, input)
    if (!v.ok) throw new HttpError(422, v.error, { qid: q.qid })
    const after = { ...before, [q.qid]: v.answer }
    const next = step(qs, after, q.qid, 'next')
    const revision = await repo.saveAnswer(t, a, j, q.qid, v.answer, next?.qid ?? null)
    const content = await runDecision(t, a, 'answer_saved', { journey: j, answers: after, slot: 'content' })
    return { revision, next: next?.qid ?? null, progress: progress(qs, after), content: content && content.outcome !== 'default' ? await contentFor(content) : null }
  })
}
async function contentFor(d: Decision) {
  if (!d.action.contentKey) return null
  const [c] = await cfg.content([d.action.contentKey])
  return c ? { ...c, ruleId: d.rule?.ruleId, ruleVersion: d.rule?.version, outcome: d.outcome } : null
}
export const contentForDecision = contentFor

export async function completeDiscovery(a: Actor, journeyId: string) {
  if (!canContribute(a) || has(a, 'partner')) throw FORBIDDEN()
  const [objectives, pathways] = await Promise.all([cfg.objectives(), cfg.pathways()])
  return repo.tx(a, async (t) => {
    // Security F12: lock the journey row, then refuse a journey past the editable stages. Without both, completing
    // discovery on a journey in approve/deliver/measure (or racing a proposal submission) pulled it back to recommend.
    const j = await repo.lockJourney(t, a, journeyId)
    if (!j) throw NOT_AVAILABLE()
    if (!EDITABLE_STAGES.includes(j.stage)) { await repo.audit(t, a, 'complete_discovery', 'journey', j.id, 'denied', j.org_id); throw new HttpError(409, 'Discovery is closed for this journey: its proposal is in review or delivery has started.') }
    const qs = (await cfg.questionSet(j.question_set_key, j.question_set_version)) as QuestionSet
    const answers = await repo.getAnswers(t, j.id)
    const p = progress(qs, answers)
    if (!p.complete) throw new HttpError(422, 'Some required questions are still open.', { missing: p.requiredMissing })
    const ports = localPorts({ objectives, pathways, tx: t })
    const ctx = { orgId: j.org_id, orgKind: j.org_kind, journeyId: j.id, objectiveKey: j.objective_key, answers }
    const rec = await ports.recommender.recommend(ctx)
    const ontology = await ports.ontology.evaluate(ctx)
    await repo.setStage(t, a, j, 'recommend', 'discovery_completed')
    await repo.audit(t, a, 'complete_discovery', 'journey', j.id, 'allowed', j.org_id)
    const pw = rec.primary
    const body = { source: rec.source, title: pw?.title ?? 'Consultant review needed', why: pw?.why ?? 'Your answers do not yet support a confident pathway. A Wigmore consultant will review them with you; no outcome is promised yet.',
      confidence: rec.confidence, unresolved: rec.unresolved, alternatives: rec.alternatives, prerequisites: pw?.prerequisites ?? [], dependencies: pw?.dependencies ?? [], risks: pw?.risks ?? [],
      benefits: pw?.benefits ?? [], nextSteps: pw?.nextSteps ?? ['Book a review with a consultant'], explanation: rec.explanation, gaps: ontology.gaps, packageKey: pw?.packageKey ?? null }
    const recId = (await t.query('INSERT INTO portal.recommendations (journey_id, org_id, pathway_key, body, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [j.id, j.org_id, pw?.key ?? 'consultant-review', body, a.principalId])).rows[0].id
    if (pw) {
      const wf = await ports.workflowSelector.select(ctx, pw.key)
      const run = await ports.executor.execute(ctx, wf.workflowKey, `roadmap:${j.id}:${recId}`)
      if (run.status === 'succeeded' && !run.duplicate) await t.query('INSERT INTO portal.roadmaps (journey_id, org_id, recommendation_id, body) VALUES ($1,$2,$3,$4)', [j.id, j.org_id, recId, buildRoadmap(pw, new Date(Date.now() + 14 * 86400000))])
    }
    await routeDiscoveryReview(t, a, j, recId) // item 4: the delegated consultant reviews the completed discovery
    const d = await runDecision(t, a, 'discovery_completed', { journey: { ...j, stage: 'recommend' }, answers, slot: 'next_action' })
    return { recommendationId: recId, next: d?.action ?? null }
  })
}

// ---------------------------------------------------------------- commercial workflow
const capsOf = (a: Actor): Capability[] => [...(canAuthorProposal(a) ? ['author' as const] : []), ...(has(a, 'approver') ? ['approver' as const] : []), ...(has(a, 'customer', 'prospect') ? ['customer' as const] : [])]

export async function createDraftProposal(a: Actor, journeyId: string) {
  if (!canAuthorProposal(a)) throw FORBIDDEN()
  return repo.tx(a, async (t) => {
    // Security F14: the journey row lock serialises concurrent "prepare draft" requests, so the live-proposal check below
    // sees a draft committed meanwhile; the partial unique index proposals_one_live (db/portal/008) is the guarantee.
    const j = await repo.lockJourney(t, a, journeyId)
    if (!j) throw NOT_AVAILABLE()
    const existing = await repo.proposalFor(t, j.id)
    // One live proposal per journey; after a decline or a withdrawal a fresh draft (new proposal, v1) may be prepared.
    if (existing && !['rejected', 'withdrawn'].includes(existing.status)) throw new HttpError(409, 'A proposal already exists for this journey.')
    const rec = await repo.latestRecommendation(t, j.id)
    const rm = await repo.latestRoadmap(t, j.id)
    if (!rec || !rm) throw new HttpError(422, 'A recommendation and roadmap are needed before a draft proposal.')
    const qs = (await cfg.questionSet(j.question_set_key, j.question_set_version)) as QuestionSet
    const s = summarize(qs, await repo.getAnswers(t, j.id))
    const pkg = rec.body.packageKey ? await cfg.pkg(rec.body.packageKey) : null
    const body = {
      objective: j.objective_text ?? (await cfg.objective(j.objective_key))?.title ?? j.objective_key, pathway: rec.body.title,
      scope: s.groups.requirements.map((r) => `${r.question} ${r.answer}`).slice(0, 8),
      activities: rm.body.stages.map((st: { stage: string; milestones: string[] }) => `${st.stage}: ${st.milestones.join('; ')}`),
      assumptions: [...s.assumptions, ...rec.body.prerequisites.map((p: string) => `Prerequisite: ${p}`)],
      exclusions: ['Licence procurement', 'Work outside the confirmed scope'],
      timeline: { start: rm.body.stages[0]?.start, end: rm.body.stages.at(-1)?.end, totalEffortDays: rm.body.totalEffortDays },
      pricing: pkg ? priceDraft(pkg) : null,
    }
    const pid = (await t.query(`INSERT INTO portal.proposals (journey_id, org_id, status, current_version, created_by) VALUES ($1,$2,'draft',1,$3) RETURNING id`, [j.id, j.org_id, a.principalId])
      .catch((e) => { if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'A proposal already exists for this journey.'); throw e })).rows[0].id
    await t.query('INSERT INTO portal.proposal_versions (proposal_id, version, org_id, body, fingerprint, created_by) VALUES ($1,1,$2,$3,$4,$5)', [pid, j.org_id, body, fingerprint(body), a.principalId])
    await repo.setStage(t, a, j, 'validate', 'proposal_drafted')
    await repo.audit(t, a, 'create', 'proposal', pid, 'allowed', j.org_id)
    return { proposalId: pid }
  })
}

async function loadProposal(t: Tx, a: Actor, proposalId: string) {
  if (!UUID.test(proposalId)) { await repo.audit(t, a, 'read', 'proposal', null, 'denied'); throw NOT_AVAILABLE() }
  const p = (await t.query('SELECT * FROM portal.proposals WHERE id = $1 FOR UPDATE', [proposalId])).rows[0]
  if (!p) { await repo.audit(t, a, 'read', 'proposal', proposalId, 'denied'); throw NOT_AVAILABLE() }
  const v = (await t.query('SELECT * FROM portal.proposal_versions WHERE proposal_id = $1 AND version = $2', [p.id, p.current_version])).rows[0]
  const j = (await repo.getJourney(t, a, p.journey_id))!
  return { p, v, j }
}

const REVIEW = ['approve', 'request_changes', 'reject']
const DECISION: Record<string, 'approved' | 'changes_requested' | 'rejected'> = { approve: 'approved', request_changes: 'changes_requested', reject: 'rejected' }
export async function proposalAction(a: Actor, proposalId: string, input: { action: 'submit' | 'approve' | 'request_changes' | 'reject' | 'accept' | 'withdraw' | 'revise'; fingerprint?: string; comment?: string; assumptions?: string[]; exclusions?: string[] }) {
  return repo.tx(a, async (t) => {
    const { p, v, j } = await loadProposal(t, a, proposalId)
    const isAuthor = v.created_by === a.principalId
    const caps = capsOf(a)
    // Approvers may review only organisations they are assigned to as approver (membership), never by role alone.
    if (REVIEW.includes(input.action) && !(await t.query(`SELECT 1 FROM portal.memberships WHERE principal_id = $1 AND org_id = $2 AND relation = 'approver' AND (expires_at IS NULL OR expires_at > now())`, [a.principalId, p.org_id])).rowCount) {
      await repo.audit(t, a, input.action, 'proposal', p.id, 'denied', p.org_id); throw FORBIDDEN('You are not an assigned approver for this organisation.')
    }
    const tr = transition(p.status as ProposalStatus, input.action, caps, { isVersionAuthor: isAuthor })
    if (!tr.ok) { await repo.audit(t, a, input.action, 'proposal', p.id, 'denied', p.org_id); throw new HttpError(tr.error.startsWith('not authorised') || tr.error.includes('own version') ? 403 : 409, tr.error) }
    if (REVIEW.includes(input.action)) {
      if (!input.fingerprint || input.fingerprint !== v.fingerprint) throw new HttpError(409, 'This version changed since you opened it. Reload and review again.')
      if (NEEDS_COMMENT.includes(input.action) && (input.comment ?? '').trim().length < 5) throw new HttpError(422, 'Say what should change (a short comment for the author).')
      await t.query('INSERT INTO portal.approvals (proposal_id, version, org_id, decision, approver, fingerprint, comment) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [p.id, v.version, p.org_id, DECISION[input.action], a.principalId, v.fingerprint, input.comment?.slice(0, 1000) ?? null])
      if (input.action === 'approve') {
        await t.query('UPDATE portal.proposal_versions SET approved = true WHERE proposal_id = $1 AND version = $2', [p.id, v.version])
        await t.query(`UPDATE portal.proposals SET status = 'approved', approved_version = $2, updated_at = now() WHERE id = $1`, [p.id, v.version])
        await repo.event(t, a, p.org_id, j.id, 'proposal_approved', { version: v.version })
        const tpl = await cfg.engagementTemplate('proposal-approved')
        if (tpl) await repo.engage(t, { orgId: p.org_id, journeyId: j.id, recipient: v.created_by, channel: 'portal', templateKey: tpl.key, purpose: tpl.purpose, status: 'delivered', subject: tpl.subject, body: fill(tpl.body, { version: String(v.version), objective: j.objective_text ?? j.objective_key }), dedupeKey: `proposal-approved:${p.id}:${v.version}` })
      } else {
        // Returned for changes → the journey goes back to the draft stage; declined → back to the recommendation,
        // from which a new draft can be prepared. Either way the author is told why (portal message).
        const changes = input.action === 'request_changes'
        await t.query(`UPDATE portal.proposals SET status = $2, updated_at = now() WHERE id = $1`, [p.id, DECISION[input.action]])
        await repo.setStage(t, a, j, changes ? 'validate' : 'recommend', changes ? 'proposal_changes_requested' : 'proposal_rejected')
        const tpl = await cfg.engagementTemplate(changes ? 'proposal-changes-requested' : 'proposal-declined')
        if (tpl) await repo.engage(t, { orgId: p.org_id, journeyId: j.id, recipient: v.created_by, channel: 'portal', templateKey: tpl.key, purpose: tpl.purpose, status: 'delivered', subject: fill(tpl.subject, { objective: j.objective_text ?? j.objective_key }), body: fill(tpl.body, { version: String(v.version), comment: (input.comment ?? '').slice(0, 300) }), dedupeKey: `${tpl.key}:${p.id}:${v.version}` })
      }
    } else if (input.action === 'submit') {
      await t.query(`UPDATE portal.proposals SET status = 'in_review', updated_at = now() WHERE id = $1`, [p.id])
      await repo.setStage(t, a, j, 'approve', 'proposal_submitted')
      const reviewRound = (await t.query('SELECT count(*)::int AS n FROM portal.approvals WHERE proposal_id = $1 AND version = $2', [p.id, v.version])).rows[0].n as number
      await routeCommercialReview(t, a, j, p.id, v.version, v.created_by, reviewRound) // item 4: assigned approvers, never the author
      const d = await runDecision(t, a, 'proposal_submitted', { journey: j })
      if (d?.action.type === 'notify_reviewer' && d.action.templateKey) {
        const tpl = await cfg.engagementTemplate(d.action.templateKey)
        const approvers = (await t.query('SELECT * FROM portal.org_people($1, $2)', [p.org_id, 'approver'])).rows
        // One notification per submission: a version resubmitted after "changes requested" is a new review round.
        const round = (await t.query('SELECT count(*)::int AS n FROM portal.approvals WHERE proposal_id = $1 AND version = $2', [p.id, v.version])).rows[0].n as number
        for (const r of approvers) if (tpl) await repo.engage(t, { orgId: p.org_id, journeyId: j.id, recipient: r.principal_id, channel: 'internal', templateKey: tpl.key, ruleId: d.rule?.ruleId, ruleVersion: d.rule?.version, purpose: tpl.purpose, status: 'delivered', subject: fill(tpl.subject, { objective: j.objective_text ?? j.objective_key }), body: fill(tpl.body, { name: r.display_name, version: String(v.version) }), dedupeKey: `proposal-review-notify:${p.id}:${v.version}:r${round}:${r.principal_id}` })
      }
    } else if (input.action === 'revise') {
      const body = { ...v.body, ...(input.assumptions ? { assumptions: input.assumptions.map((s) => s.slice(0, 300)).slice(0, 20) } : {}), ...(input.exclusions ? { exclusions: input.exclusions.map((s) => s.slice(0, 300)).slice(0, 20) } : {}) }
      const nv = v.version + 1
      await t.query('INSERT INTO portal.proposal_versions (proposal_id, version, org_id, body, fingerprint, created_by) VALUES ($1,$2,$3,$4,$5,$6)', [p.id, nv, p.org_id, body, fingerprint(body), a.principalId])
      await t.query(`UPDATE portal.proposals SET status = 'draft', current_version = $2, updated_at = now() WHERE id = $1`, [p.id, nv])
      await repo.event(t, a, p.org_id, j.id, 'proposal_revised', { version: nv })
    } else if (input.action === 'accept') {
      if (!a.orgIds.includes(p.org_id)) throw FORBIDDEN()
      await t.query(`UPDATE portal.proposals SET status = 'accepted', updated_at = now() WHERE id = $1`, [p.id])
      await repo.setStage(t, a, j, 'deliver', 'proposal_accepted')
      await seedDelivery(t, a, j)
    } else if (input.action === 'withdraw') {
      await t.query(`UPDATE portal.proposals SET status = 'withdrawn', updated_at = now() WHERE id = $1`, [p.id])
      await repo.setStage(t, a, j, 'recommend', 'proposal_withdrawn')
    }
    await repo.audit(t, a, input.action, 'proposal', p.id, 'allowed', p.org_id)
    return { status: tr.to }
  })
}
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '')

/** On acceptance: milestones from the roadmap and an outcome record from the discovery answers (no actual yet). */
async function seedDelivery(t: Tx, a: Actor, j: repo.Journey) {
  const rm = await repo.latestRoadmap(t, j.id)
  if (rm && !(await repo.milestones(t, j.id)).length) {
    let i = 0
    for (const st of rm.body.stages as { stage: string; workstream: string; milestones: string[]; end: string }[])
      for (const m of st.milestones) await t.query(`INSERT INTO portal.milestones (journey_id, org_id, title, workstream, owner_side, due_date, sort) VALUES ($1,$2,$3,$4,'joint',$5,$6)`, [j.id, j.org_id, m, st.workstream, st.end, i++])
  }
  const ans = await repo.getAnswers(t, j.id)
  const qs = (await cfg.questionSet(j.question_set_key, j.question_set_version)) as QuestionSet
  const metricQ = qs.questions.find((q) => q.qid === 'success_metric')
  const metric = ans.success_metric?.state === 'answered' ? metricQ?.options?.find((o) => o.value === ans.success_metric.value)?.label : null
  if (metric && ans.baseline?.state === 'answered' && ans.target?.state === 'answered' && !(await repo.outcomes(t, j.id)).length) {
    const b = Number(ans.baseline.value), tg = Number(ans.target.value)
    // Measurement period: from acceptance to the customer's "first results" date, else to the end of the roadmap.
    const start = new Date().toISOString().slice(0, 10)
    const end = ans.target_date?.state === 'answered' && typeof ans.target_date.value === 'string' && ans.target_date.value > start ? ans.target_date.value : (rm?.body.stages.at(-1)?.end ?? null)
    await t.query(`INSERT INTO portal.outcomes (journey_id, org_id, metric, unit, direction, baseline, target, period_start, period_end, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false)`, [j.id, j.org_id, metric, metric.includes('%') ? '%' : 'value', tg < b ? 'decrease' : 'increase', b, tg, start, end])
  }
}

// ---------------------------------------------------------------- delivery and outcomes
export async function updateMilestone(a: Actor, milestoneId: string, status: 'planned' | 'in_progress' | 'done' | 'delayed') {
  return repo.tx(a, async (t) => {
    // Look up under RLS first: an id outside the actor's organisations answers exactly like an id that does not exist
    // (404, same body), whatever the actor's role. The role check applies only to milestones the actor can see.
    const m = UUID.test(milestoneId) ? (await t.query('SELECT * FROM portal.milestones WHERE id = $1', [milestoneId])).rows[0] : null
    if (!m) { await repo.audit(t, a, 'update', 'milestone', UUID.test(milestoneId) ? milestoneId : null, 'denied'); throw NOT_AVAILABLE() }
    if (!has(a, 'consultant')) { await repo.audit(t, a, 'update', 'milestone', m.id, 'denied', m.org_id); throw FORBIDDEN('Milestones are updated by the delivery team.') }
    const j = (await repo.getJourney(t, a, m.journey_id))!
    await t.query('UPDATE portal.milestones SET status = $2, updated_at = now() WHERE id = $1', [m.id, status])
    await repo.audit(t, a, 'update', 'milestone', m.id, 'allowed', m.org_id)
    await repo.event(t, a, m.org_id, j.id, `milestone_${status}`, { milestone: m.id })
    if (status === 'delayed') {
      const d = await runDecision(t, a, 'milestone_delayed', { journey: j })
      if (d?.action.type === 'notify_reviewer' && d.action.templateKey) {
        const tpl = await cfg.engagementTemplate(d.action.templateKey)
        const people = (await t.query('SELECT * FROM portal.org_people($1, $2)', [m.org_id, 'delegate'])).rows
        for (const r of people) if (tpl) await repo.engage(t, { orgId: m.org_id, journeyId: j.id, recipient: r.principal_id, channel: 'internal', templateKey: tpl.key, ruleId: d.rule?.ruleId, ruleVersion: d.rule?.version, purpose: tpl.purpose, status: 'delivered', subject: fill(tpl.subject, { objective: j.objective_text ?? j.objective_key }), body: fill(tpl.body, { name: r.display_name, objective: j.objective_text ?? j.objective_key }), dedupeKey: `milestone-delayed:${m.id}:${new Date().toISOString().slice(0, 10)}:${r.principal_id}` })
      }
    }
    return { ok: true }
  })
}

export async function recordOutcome(a: Actor, outcomeId: string, input: { actual: number; evidence: string }) {
  return repo.tx(a, async (t) => {
    // Same order as updateMilestone: existence (under RLS) before role, so outsiders always get the 404.
    const o = UUID.test(outcomeId) ? (await t.query('SELECT * FROM portal.outcomes WHERE id = $1 FOR UPDATE', [outcomeId])).rows[0] : null
    if (!o) { await repo.audit(t, a, 'update', 'outcome', UUID.test(outcomeId) ? outcomeId : null, 'denied'); throw NOT_AVAILABLE() }
    const tr = outcomeTransition(o.status, 'record', await outcomeCaps(t, a, o))
    if (!tr.ok) { await repo.audit(t, a, 'update', 'outcome', o.id, 'denied', o.org_id); throw new HttpError(tr.status, tr.error) }
    // M11: every recorded result is a new, append-only version (db/portal/006); the outcome row mirrors the latest.
    const version = o.current_version + 1
    const source = input.evidence.trim().slice(0, 200)
    await t.query(`INSERT INTO portal.outcome_versions (outcome_id, org_id, journey_id, version, kind, actual, source, created_by) VALUES ($1,$2,$3,$4,'result',$5,$6,$7)`, [o.id, o.org_id, o.journey_id, version, input.actual, source, a.principalId])
    const ev = [...(o.evidence ?? []), { label: source, recordedAt: new Date().toISOString().slice(0, 10), source: 'portal', by: a.name }]
    await t.query(`UPDATE portal.outcomes SET actual = $2, evidence = $3, current_version = $4, status = 'result_recorded', updated_at = now() WHERE id = $1`, [o.id, input.actual, JSON.stringify(ev), version])
    await repo.audit(t, a, 'update', 'outcome', o.id, 'allowed', o.org_id)
    const j = (await repo.getJourney(t, a, o.journey_id))!
    await repo.event(t, a, o.org_id, j.id, 'outcome_recorded', { outcome: o.id, version })
    if (j.stage === 'deliver') await repo.setStage(t, a, j, 'measure', 'measurement_started') // first measured actual: the journey is now measured against its baseline
    await runDecision(t, a, 'outcome_recorded', { journey: j, slot: 'content' })
    return { ok: true, version, status: tr.to }
  })
}

/** What this actor may do with one outcome (visible under RLS already). */
async function outcomeCaps(t: Tx, a: Actor, o: { id: string; org_id: string }) {
  const contributor = has(a, 'consultant', 'customer') && a.orgIds.includes(o.org_id)
  const reviewer = has(a, 'approver', 'consultant') && (await t.query('SELECT portal.is_outcome_reviewer($1, $2) AS ok', [a.principalId, o.org_id])).rows[0].ok === true
  const authored = (await t.query('SELECT 1 FROM portal.outcome_versions WHERE outcome_id = $1 AND created_by = $2 LIMIT 1', [o.id, a.principalId])).rowCount === 1
  return { contributor, reviewer, authored }
}

/**
 * Outcome verification (M11 item 2): submit evidence → request verification → verified | returned (reason required).
 * The service answers clearly; the database (db/portal/006 triggers, forced RLS, insert-only grants) is the guarantee.
 * Verification emits `outcome.verified` into journey_events (not a rule trigger: no Payload trigger list change).
 */
export async function outcomeAction(a: Actor, outcomeId: string, input: { action: 'submit_evidence' | 'request_verification' | 'verify' | 'return'; reference?: string; reason?: string; version?: number }) {
  return repo.tx(a, async (t) => {
    const o = UUID.test(outcomeId) ? (await t.query('SELECT * FROM portal.outcomes WHERE id = $1 FOR UPDATE', [outcomeId])).rows[0] : null
    if (!o) { await repo.audit(t, a, input.action, 'outcome', UUID.test(outcomeId) ? outcomeId : null, 'denied'); throw NOT_AVAILABLE() }
    const tr = outcomeTransition(o.status, input.action, await outcomeCaps(t, a, o), { reason: input.reason })
    if (!tr.ok) { await repo.audit(t, a, input.action, 'outcome', o.id, 'denied', o.org_id); throw new HttpError(tr.status, tr.error) }
    // Security F13: a review is for the version the reviewer saw. Without this, a verify sent for v1 verified a v2 recorded,
    // evidenced and put up for verification after the reviewer opened the page.
    if (input.action === 'verify' || input.action === 'return') {
      if (typeof input.version !== 'number') throw new HttpError(422, 'Say which version you reviewed.')
      if (input.version !== o.current_version) { await repo.audit(t, a, input.action, 'outcome', o.id, 'denied', o.org_id); throw new HttpError(409, 'A newer result was recorded since you opened this. Reload and review the current version.') }
    }
    const j = (await repo.getJourney(t, a, o.journey_id))!
    if (input.action === 'submit_evidence') {
      const ref = (input.reference ?? '').trim()
      if (ref.length < 3) throw new HttpError(422, 'Name the evidence (for example the report it comes from).')
      await t.query(`INSERT INTO portal.outcome_versions (outcome_id, org_id, journey_id, version, kind, source, created_by) VALUES ($1,$2,$3,$4,'evidence',$5,$6)`, [o.id, o.org_id, o.journey_id, o.current_version, ref.slice(0, 200), a.principalId])
      await t.query(`UPDATE portal.outcomes SET status = 'evidence_submitted', updated_at = now() WHERE id = $1`, [o.id])
      await repo.event(t, a, o.org_id, j.id, 'outcome_evidence_submitted', { outcome: o.id, version: o.current_version })
    } else if (input.action === 'request_verification') {
      await t.query(`UPDATE portal.outcomes SET status = 'verification_pending', updated_at = now() WHERE id = $1`, [o.id])
      await repo.event(t, a, o.org_id, j.id, 'outcome_verification_requested', { outcome: o.id, version: o.current_version })
      await routeOutcomeVerification(t, a, j, o.id, o.current_version) // item 4: assigned to the authorised reviewers
    } else {
      const decision = input.action === 'verify' ? 'verified' : 'returned'
      await t.query(`INSERT INTO portal.outcome_verifications (outcome_id, org_id, journey_id, version, decision, reviewer, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [o.id, o.org_id, o.journey_id, o.current_version, decision, a.principalId, input.reason?.trim().slice(0, 1000) || null])
      if (decision === 'verified') {
        await t.query(`UPDATE portal.outcomes SET status = 'verified', verified_version = current_version, updated_at = now() WHERE id = $1`, [o.id])
        const r = (await t.query(`SELECT actual FROM portal.outcome_versions WHERE outcome_id = $1 AND version = $2 AND kind = 'result'`, [o.id, o.current_version])).rows[0]
        await repo.event(t, a, o.org_id, j.id, 'outcome.verified', { outcome: o.id, version: o.current_version, achievement: achievement({ target: Number(o.target), actual: r ? Number(r.actual) : null, direction: o.direction }) })
      } else {
        await t.query(`UPDATE portal.outcomes SET status = 'returned', updated_at = now() WHERE id = $1`, [o.id])
        await repo.event(t, a, o.org_id, j.id, 'outcome_returned', { outcome: o.id, version: o.current_version })
      }
    }
    await repo.audit(t, a, input.action, 'outcome', o.id, 'allowed', o.org_id)
    return { status: tr.to, version: o.current_version }
  })
}

// ---------------------------------------------------------------- engagements: resume reminders (email preview adapter)
export async function sweepReminders(a: Actor) {
  if (!has(a, 'consultant')) throw FORBIDDEN()
  return repo.tx(a, async (t) => {
    const rules = await cfg.rules()
    const js = (await repo.listJourneys(t)).filter((j) => j.stage === 'discover' && j.status === 'active')
    const out: { journeyId: string; status: string; reason: string }[] = []
    for (const j of js) {
      const contact = (await t.query('SELECT * FROM portal.journey_contact($1)', [j.id])).rows[0]
      const daysSince = Math.floor((Date.now() - new Date(j.updated_at).getTime()) / 86400000)
      const d = await runDecision(t, a, 'assessment_incomplete', { journey: j, ctx: { daysSinceUpdate: daysSince, serviceEmailOptIn: !!contact?.service_email }, rules })
      if (!d || d.action.type !== 'send_email') { out.push({ journeyId: j.id, status: 'not_eligible', reason: d?.evaluated.find((e) => e.ruleId === 'resume-reminder-email')?.reason ?? 'no rule' }); continue }
      const tpl = await cfg.engagementTemplate(d.action.templateKey ?? '')
      if (!tpl || !contact) continue
      const week = Math.floor(Date.now() / (7 * 86400000))
      const sent = await repo.engage(t, { orgId: j.org_id, journeyId: j.id, recipient: contact.principal_id, channel: 'email', templateKey: tpl.key, ruleId: d.rule?.ruleId, ruleVersion: d.rule?.version, purpose: tpl.purpose, status: 'previewed',
        reason: 'Email adapter: preview only, nothing sent (ADR-009)', subject: fill(tpl.subject, { objective: j.objective_text ?? j.objective_key }), body: fill(tpl.body, { name: contact.display_name, objective: j.objective_text ?? j.objective_key, link: `${process.env.PORTAL_ORIGIN ?? ''}${journeyHref(j.id)}/discover` }), dedupeKey: `resume-reminder:${j.id}:${week}` })
      out.push({ journeyId: j.id, status: sent ? 'previewed' : 'duplicate_suppressed', reason: sent ? 'rule matched' : 'already sent this week' })
    }
    return out
  })
}

export async function setPreferences(a: Actor, prefs: { serviceEmail: boolean }) {
  return repo.tx(a, async (t) => {
    await t.query(`UPDATE portal.principals SET preferences = preferences || $2::jsonb WHERE id = $1`, [a.principalId, JSON.stringify({ serviceEmail: prefs.serviceEmail })])
    return { ok: true }
  })
}

export async function messages(a: Actor) { return repo.tx(a, (t) => repo.inbox(t, a)) }
export async function internalHome(a: Actor) {
  return repo.tx(a, async (t) => ({ orgs: await repo.listOrgs(t), journeys: await repo.listJourneys(t),
    queue: (await t.query(`SELECT p.id, p.status, p.current_version, p.updated_at, j.objective_key, j.objective_text, o.name AS org_name, v.created_by, v.fingerprint FROM portal.proposals p JOIN portal.journeys j ON j.id = p.journey_id JOIN portal.organizations o ON o.id = p.org_id JOIN portal.proposal_versions v ON v.proposal_id = p.id AND v.version = p.current_version ORDER BY p.updated_at DESC`)).rows,
    metrics: await repo.pilotMetrics(t) }))
}
export async function proposalDetail(a: Actor, id: string) {
  return repo.tx(a, async (t) => {
    if (!UUID.test(id)) { await repo.audit(t, a, 'read', 'proposal', null, 'denied'); return null }
    const p = (await t.query('SELECT journey_id FROM portal.proposals WHERE id = $1', [id])).rows[0]
    if (!p) { await repo.audit(t, a, 'read', 'proposal', id, 'denied'); return null }
    const j = await repo.getJourney(t, a, p.journey_id)
    const full = await repo.proposalFor(t, p.journey_id)
    const assigned = (await t.query(`SELECT 1 FROM portal.memberships WHERE principal_id = $1 AND org_id = $2 AND relation = 'approver'`, [a.principalId, j!.org_id])).rowCount === 1
    return { journey: j!, proposal: full, canReview: has(a, 'approver') && assigned }
  })
}
export type { Pathway }
