import { evaluate, explain, specificity, type Check } from './conditions'
import type { Answers, Condition, Ctx } from './types'

/**
 * Personalisation decisioning (prompt §13, board 06/17). Pure and deterministic:
 *   1 authorize (caller passes an already-authorised context; unauthorised => no decision)
 *   2 resolve context (caller)  3 eligibility  4 rank  5 select or fallback/default  6 deliver (caller)  7 log (caller)
 * A rule can only choose among ALLOWED_ACTIONS; no action grants data access.
 * Every evaluated rule carries `checks`: one line per gate (status, trigger, dates, audience, consent, frequency and
 * each leaf condition with the value it saw), so the simulator and the decision log explain why a rule did or did not
 * match (M10).
 */
export const TRIGGERS = ['portal_visit', 'objective_selected', 'answer_saved', 'assessment_incomplete', 'discovery_completed',
  'proposal_submitted', 'proposal_approved', 'milestone_delayed', 'outcome_recorded', 'help_requested'] as const
export type Trigger = (typeof TRIGGERS)[number]
export const ALLOWED_ACTIONS = ['show_next_action', 'show_content', 'load_question_set', 'notify_reviewer', 'show_corrective_action', 'show_evidence', 'send_email', 'show_engagement'] as const
export type ActionType = (typeof ALLOWED_ACTIONS)[number]
/** Where a selected experience is shown. next_action/content are the original overview slots; the rest are in-app engagement placements. */
export const PLACEMENTS = ['next_action', 'content', 'banner', 'tooltip', 'checklist', 'card', 'notification'] as const
export type Placement = (typeof PLACEMENTS)[number]
export type Action = { type: ActionType; label?: string; href?: string; contentKey?: string; templateKey?: string; templateKeys?: string[]; placement?: Placement }
export const CHANNELS = ['portal', 'in_app', 'internal', 'email'] as const
export type Channel = (typeof CHANNELS)[number]

/**
 * Frequency controls. cap/windowHours: at most `cap` selections per window. perUser: count per person (default: per
 * journey, or per person when there is no journey). cooldownHours: minimum gap after the last selection.
 * maxImpressions: lifetime impressions per person. suppressAfterDismiss: an engagement the person dismissed or completed is not shown again.
 */
export type Frequency = { cap: number; windowHours: number; perUser?: boolean; cooldownHours?: number; maxImpressions?: number; suppressAfterDismiss?: boolean }
/** What a subject has already seen of one rule (decision logs + engagement events), resolved by the caller. */
export type Exposure = { selectedAt: string[]; impressions: number; dismissed: boolean }

export type Rule = {
  ruleId: string
  name: string
  version: number
  status: 'draft' | 'published' | 'disabled'
  trigger: Trigger
  conditions?: Condition | null
  priority: number
  eligibility?: { roles?: string[]; stages?: string[]; orgKinds?: string[]; consent?: 'performance' | null }
  action: Action
  channel: Channel
  placement?: Placement | null
  fallback?: Action | null
  frequency?: Frequency | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
  owner?: string
}

export type DecisionInput = {
  trigger: Trigger
  authorized: boolean
  ctx: Ctx & { roles?: string[]; stage?: string; orgKind?: string; consentPerformance?: boolean }
  answers?: Answers
  rules: Rule[]
  /** Legacy: how many times each rule already fired for this subject within its window. */
  history?: Record<string, number>
  /** Per-rule exposure with timestamps; when given it takes precedence over `history`. */
  exposure?: Record<string, Exposure>
  now?: Date
  /** Simulation lets admins evaluate drafts against synthetic context; never used for real delivery. */
  includeDrafts?: boolean
}
export type Evaluated = { ruleId: string; version: number; eligible: boolean; reason: string; checks: Check[] }
export type Decision = {
  outcome: 'selected' | 'fallback' | 'default'
  rule: { ruleId: string; version: number } | null
  action: Action
  channel: Channel
  evaluated: Evaluated[]
  reason: string
}

export const NEUTRAL_DEFAULT: Action = { type: 'show_next_action', label: 'Explore objectives', href: '/#objectives' }
/** The placement a rule renders in: explicit, else derived from the action type (backward compatible with M1–M9 rules). */
/** Notifications and emails (notify_reviewer, send_email) and question loading are not shown in a placement: null. */
export const placementOf = (r: Pick<Rule, 'placement' | 'action'>): Placement | null =>
  r.placement ?? r.action.placement ?? (['show_next_action', 'show_corrective_action'].includes(r.action.type) ? 'next_action' : ['show_content', 'show_evidence'].includes(r.action.type) ? 'content' : r.action.type === 'show_engagement' ? 'card' : null)

/** Frequency gate. Returns null when allowed, else the reason. Pure: `now` and exposure are inputs. */
export function frequencyBlock(f: Frequency | null | undefined, ruleId: string, input: Pick<DecisionInput, 'history' | 'exposure' | 'now'>): string | null {
  if (!f) return null
  const now = (input.now ?? new Date()).getTime()
  const ex = input.exposure?.[ruleId]
  if (ex) {
    if (f.suppressAfterDismiss && ex.dismissed) return 'suppressed: dismissed or completed by this person'
    if (f.maxImpressions !== undefined && ex.impressions >= f.maxImpressions) return `max impressions ${f.maxImpressions} reached`
    const times = ex.selectedAt.map((s) => Date.parse(s)).filter((t) => !Number.isNaN(t))
    if (f.cooldownHours && times.some((t) => now - t < f.cooldownHours! * 3600_000)) return `cooldown ${f.cooldownHours}h not elapsed`
    const inWindow = times.filter((t) => now - t < f.windowHours * 3600_000).length
    if (inWindow >= f.cap) return `frequency cap ${f.cap}/${f.windowHours}h reached${f.perUser ? ' (per person)' : ''}`
    return null
  }
  if ((input.history?.[ruleId] ?? 0) >= f.cap) return `frequency cap ${f.cap}/${f.windowHours}h reached`
  return null
}

export function eligibility(r: Rule, input: DecisionInput): { eligible: boolean; reason: string; conditionsMatch?: boolean; checks: Check[] } {
  const now = input.now ?? new Date()
  const checks: Check[] = []
  const gate = (test: string, pass: boolean, actual?: unknown) => { checks.push({ test, pass, actual }); return pass }
  const stop = (reason: string, extra: Partial<{ conditionsMatch: boolean }> = {}) => ({ eligible: false, reason, checks, ...extra })
  if (!gate('action type is allowed', (ALLOWED_ACTIONS as readonly string[]).includes(r.action.type), r.action.type)) return stop('action type not allowed')
  if (!gate('rule is not disabled', r.status !== 'disabled', r.status)) return stop('disabled')
  if (!gate(input.includeDrafts ? 'published or draft (simulation)' : 'rule is published', r.status !== 'draft' || !!input.includeDrafts, r.status)) return stop('draft (not published)')
  if (!gate(`trigger is ${r.trigger}`, r.trigger === input.trigger, input.trigger)) return stop('different trigger')
  if (r.effectiveFrom && !gate(`effective from ${r.effectiveFrom}`, now >= new Date(r.effectiveFrom), now.toISOString())) return stop('not yet effective')
  if (r.effectiveTo && !gate(`effective until ${r.effectiveTo}`, now <= new Date(r.effectiveTo), now.toISOString())) return stop('expired')
  const e = r.eligibility ?? {}
  const roles = input.ctx.roles ?? []
  if (e.roles?.length && !gate(`audience: role in [${e.roles.join(', ')}]`, e.roles.some((x) => roles.includes(x)), roles)) return stop('audience: role not targeted')
  if (e.stages?.length && !gate(`audience: stage in [${e.stages.join(', ')}]`, e.stages.includes(String(input.ctx.stage ?? '')), input.ctx.stage ?? null)) return stop('audience: stage not targeted')
  if (e.orgKinds?.length && !gate(`audience: organisation kind in [${e.orgKinds.join(', ')}]`, e.orgKinds.includes(String(input.ctx.orgKind ?? '')), input.ctx.orgKind ?? null)) return stop('audience: organisation kind not targeted')
  if (e.consent === 'performance' && !gate('consent: performance cookies granted', input.ctx.consentPerformance === true, input.ctx.consentPerformance ?? false)) return stop('consent: behavioural data not permitted')
  const fb = frequencyBlock(r.frequency, r.ruleId, input)
  if (r.frequency && !gate(`frequency: ${r.frequency.cap}/${r.frequency.windowHours}h${r.frequency.cooldownHours ? `, cooldown ${r.frequency.cooldownHours}h` : ''}${r.frequency.maxImpressions !== undefined ? `, max ${r.frequency.maxImpressions} impressions` : ''}${r.frequency.suppressAfterDismiss ? ', suppress after dismiss' : ''}`, fb === null, input.exposure?.[r.ruleId] ?? input.history?.[r.ruleId] ?? 0)) return stop(fb!)
  const leaves = explain(r.conditions ?? null, input.answers ?? {}, input.ctx)
  checks.push(...leaves)
  const match = evaluate(r.conditions ?? null, input.answers ?? {}, input.ctx)
  if (!match) return stop('conditions not met', { conditionsMatch: false })
  return { eligible: true, reason: 'eligible', conditionsMatch: true, checks }
}

/** Deterministic ranking: priority desc, specificity desc, ruleId asc (stable tie-break, board 17). */
export const rank = (rules: Rule[]): Rule[] =>
  [...rules].sort((a, b) => b.priority - a.priority || specificity(b.conditions) - specificity(a.conditions) || a.ruleId.localeCompare(b.ruleId))

export function decide(input: DecisionInput): Decision | null {
  if (!input.authorized) return null // a rule never overrides authorization
  const evaluated: Evaluated[] = []
  const eligible: Rule[] = []
  const fallbackCandidates: Rule[] = []
  for (const r of input.rules) {
    const e = eligibility(r, input)
    evaluated.push({ ruleId: r.ruleId, version: r.version, eligible: e.eligible, reason: e.reason, checks: e.checks })
    if (e.eligible) eligible.push(r)
    // A rule whose audience/trigger matched but whose conditions did not may supply its fallback.
    else if (e.conditionsMatch === false && r.fallback) fallbackCandidates.push(r)
  }
  const winner = rank(eligible)[0]
  if (winner) return { outcome: 'selected', rule: { ruleId: winner.ruleId, version: winner.version }, action: winner.action, channel: winner.channel, evaluated, reason: `highest-ranked eligible rule (priority ${winner.priority})` }
  const fb = rank(fallbackCandidates)[0]
  if (fb) return { outcome: 'fallback', rule: { ruleId: fb.ruleId, version: fb.version }, action: fb.fallback!, channel: fb.channel, evaluated, reason: 'no eligible rule; conditions unmet, using rule fallback' }
  return { outcome: 'default', rule: null, action: NEUTRAL_DEFAULT, channel: 'portal', evaluated, reason: 'no eligible rule; neutral default' }
}
