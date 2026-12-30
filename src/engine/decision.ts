import { evaluate, specificity } from './conditions'
import type { Answers, Condition, Ctx } from './types'

/**
 * Personalisation decisioning (prompt §13, board 06/17). Pure and deterministic:
 *   1 authorize (caller passes an already-authorised context; unauthorised => no decision)
 *   2 resolve context (caller)  3 eligibility  4 rank  5 select or fallback/default  6 deliver (caller)  7 log (caller)
 * A rule can only choose among ALLOWED_ACTIONS; no action grants data access.
 */
export const TRIGGERS = ['portal_visit', 'objective_selected', 'answer_saved', 'assessment_incomplete', 'discovery_completed',
  'proposal_submitted', 'proposal_approved', 'milestone_delayed', 'outcome_recorded'] as const
export type Trigger = (typeof TRIGGERS)[number]
export const ALLOWED_ACTIONS = ['show_next_action', 'show_content', 'load_question_set', 'notify_reviewer', 'show_corrective_action', 'show_evidence', 'send_email'] as const
export type ActionType = (typeof ALLOWED_ACTIONS)[number]
export type Action = { type: ActionType; label?: string; href?: string; contentKey?: string; templateKey?: string }
export type Channel = 'portal' | 'internal' | 'email'

export type Rule = {
  ruleId: string
  name: string
  version: number
  status: 'draft' | 'published' | 'disabled'
  trigger: Trigger
  conditions?: Condition | null
  priority: number
  eligibility?: { roles?: string[]; stages?: string[]; orgKinds?: string[] }
  action: Action
  channel: Channel
  fallback?: Action | null
  frequency?: { cap: number; windowHours: number } | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
  owner?: string
}

export type DecisionInput = {
  trigger: Trigger
  authorized: boolean
  ctx: Ctx & { roles?: string[]; stage?: string; orgKind?: string }
  answers?: Answers
  rules: Rule[]
  /** How many times each rule already fired for this subject within its window (from decision logs). */
  history?: Record<string, number>
  now?: Date
  /** Simulation lets admins evaluate drafts against synthetic context; never used for real delivery. */
  includeDrafts?: boolean
}
export type Evaluated = { ruleId: string; version: number; eligible: boolean; reason: string }
export type Decision = {
  outcome: 'selected' | 'fallback' | 'default'
  rule: { ruleId: string; version: number } | null
  action: Action
  channel: Channel
  evaluated: Evaluated[]
  reason: string
}

export const NEUTRAL_DEFAULT: Action = { type: 'show_next_action', label: 'Explore objectives', href: '/#objectives' }

export function eligibility(r: Rule, input: DecisionInput): { eligible: boolean; reason: string; conditionsMatch?: boolean } {
  const now = input.now ?? new Date()
  if (!(ALLOWED_ACTIONS as readonly string[]).includes(r.action.type)) return { eligible: false, reason: 'action type not allowed' }
  if (r.status === 'disabled') return { eligible: false, reason: 'disabled' }
  if (r.status === 'draft' && !input.includeDrafts) return { eligible: false, reason: 'draft (not published)' }
  if (r.trigger !== input.trigger) return { eligible: false, reason: 'different trigger' }
  if (r.effectiveFrom && now < new Date(r.effectiveFrom)) return { eligible: false, reason: 'not yet effective' }
  if (r.effectiveTo && now > new Date(r.effectiveTo)) return { eligible: false, reason: 'expired' }
  const e = r.eligibility ?? {}
  const roles = input.ctx.roles ?? []
  if (e.roles?.length && !e.roles.some((x) => roles.includes(x))) return { eligible: false, reason: 'audience: role not targeted' }
  if (e.stages?.length && !e.stages.includes(String(input.ctx.stage ?? ''))) return { eligible: false, reason: 'audience: stage not targeted' }
  if (e.orgKinds?.length && !e.orgKinds.includes(String(input.ctx.orgKind ?? ''))) return { eligible: false, reason: 'audience: organisation kind not targeted' }
  if (r.frequency && (input.history?.[r.ruleId] ?? 0) >= r.frequency.cap) return { eligible: false, reason: `frequency cap ${r.frequency.cap}/${r.frequency.windowHours}h reached` }
  const match = evaluate(r.conditions ?? null, input.answers ?? {}, input.ctx)
  if (!match) return { eligible: false, reason: 'conditions not met', conditionsMatch: false }
  return { eligible: true, reason: 'eligible', conditionsMatch: true }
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
    evaluated.push({ ruleId: r.ruleId, version: r.version, eligible: e.eligible, reason: e.reason })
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
