/**
 * Persona experience (M10, requirement 2): what each persona's workspace emphasises, derived ONLY from the authorised
 * context (roles + facts the RLS-scoped overview already computed). Pure and deterministic; unit-tested per persona.
 * The content inside the modules (next action, recommended content, banners, checklists) comes from Payload rules and
 * engagement templates; this decides the frame: headline, which journey stages are emphasised, and which modules show
 * in what order. A module never shows data the actor cannot already read (it only arranges the overview's results).
 */
export const PERSONAS = ['prospect', 'customer', 'gainsight_ae', 'consultant', 'partner', 'approver', 'experience_admin'] as const
export type PersonaKey = (typeof PERSONAS)[number]
export const MODULES = ['review-queue', 'assist-queue', 'catalogue', 'readiness', 'journeys', 'proposals', 'milestones', 'outcomes', 'resources', 'metrics', 'activity'] as const
export type ModuleKey = (typeof MODULES)[number]

/** Precedence when a principal holds several roles: the most specific working context wins. */
const PRECEDENCE: PersonaKey[] = ['experience_admin', 'approver', 'consultant', 'gainsight_ae', 'partner', 'customer', 'prospect']
export const personaOf = (roles: readonly string[]): PersonaKey | null => PRECEDENCE.find((p) => roles.includes(p)) ?? null

export type ExperienceFacts = {
  activeJourneys: number
  incompleteDiscovery: boolean
  pendingReviews: number
  delayedMilestones: number
  approvedAwaitingAcceptance: number
  stages: string[]                 // stages of the active journeys the actor can see
  hasMilestones: boolean
  hasOutcomes: boolean
  hasProposals: boolean
}
export type Experience = {
  persona: PersonaKey
  headline: string
  lead: string
  journeysTitle: string
  emphasis: string[]               // journey stages listed first and marked "focus"
  modules: ModuleKey[]
}

const BASE: Record<PersonaKey, Omit<Experience, 'persona' | 'modules'> & { modules: ModuleKey[] }> = {
  prospect: { headline: 'Find the right starting point', lead: 'Tell us the outcome you need. We ask only what a recommendation needs; nothing goes to Wigmore until you ask for a proposal review.', journeysTitle: 'Your objectives', emphasis: ['discover', 'recommend'], modules: ['readiness', 'journeys', 'resources', 'activity'] },
  customer: { headline: 'Your objectives and results', lead: 'Delivery, outcomes and decisions waiting on you, for your organisation only.', journeysTitle: 'Active objectives', emphasis: ['approve', 'deliver', 'measure'], modules: ['journeys', 'milestones', 'outcomes', 'proposals', 'resources', 'activity'] },
  gainsight_ae: { headline: 'Prepare pathways for your accounts', lead: 'Services described by deal situation, and pathways you prepare in the AE desk. Customer workspaces stay with the customer.', journeysTitle: 'Pathways in the AE desk', emphasis: ['discover', 'recommend'], modules: ['catalogue', 'journeys', 'resources', 'metrics', 'activity'] },
  consultant: { headline: 'Customers you support', lead: 'Delegated customers only, while the delegation lasts. Help requests and late milestones come first.', journeysTitle: 'Delegated journeys', emphasis: ['deliver', 'discover'], modules: ['assist-queue', 'journeys', 'milestones', 'resources', 'metrics', 'activity'] },
  partner: { headline: 'Your shared journey', lead: 'You can read and answer the journey shared with you. The rest of the organisation, proposals and pricing are not shared.', journeysTitle: 'Shared with you', emphasis: ['discover'], modules: ['journeys', 'resources', 'activity'] },
  approver: { headline: 'Commercial reviews', lead: 'Draft proposals for the organisations you are assigned to. You cannot review a version you wrote.', journeysTitle: 'Journeys in your organisations', emphasis: ['approve'], modules: ['review-queue', 'proposals', 'journeys', 'resources', 'metrics', 'activity'] },
  experience_admin: { headline: 'Experience configuration', lead: 'Rules, simulation and decision evidence. No customer data.', journeysTitle: 'Journeys', emphasis: [], modules: [] },
}

/**
 * The experience for this actor. Data-driven adjustments, still from authorised facts only:
 * - modules with nothing to show are dropped (no empty chrome), except `journeys` (its empty state is the call to action);
 * - a customer with an approved proposal waiting gets proposals first; with delayed milestones, milestones first;
 * - a prospect who has finished discovery no longer gets the readiness checklist first.
 */
export function experienceFor(roles: readonly string[], f: ExperienceFacts): Experience | null {
  const persona = personaOf(roles)
  if (!persona) return null
  const b = BASE[persona]
  let modules = [...b.modules]
  const empty: Partial<Record<ModuleKey, boolean>> = { milestones: !f.hasMilestones, outcomes: !f.hasOutcomes, proposals: !f.hasProposals }
  modules = modules.filter((m) => !empty[m])
  const front = (m: ModuleKey) => { if (modules.includes(m)) modules = [m, ...modules.filter((x) => x !== m)] }
  if (persona === 'customer' && f.delayedMilestones > 0) front('milestones')
  if (persona === 'customer' && f.approvedAwaitingAcceptance > 0) front('proposals')
  if (persona === 'prospect' && f.activeJourneys > 0 && !f.incompleteDiscovery) modules = [...modules.filter((m) => m !== 'readiness'), 'readiness']
  return { persona, ...b, modules }
}

/** Order journeys so the emphasised stages come first (stable within a group). */
export function emphasise<T extends { stage: string }>(items: T[], emphasis: string[]): (T & { focus: boolean })[] {
  const score = (s: string) => { const i = emphasis.indexOf(s); return i === -1 ? emphasis.length : i }
  return items.map((x, i) => ({ x, i })).sort((a, b) => score(a.x.stage) - score(b.x.stage) || a.i - b.i).map(({ x }) => ({ ...x, focus: emphasis.includes(x.stage) }))
}
