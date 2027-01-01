/**
 * Journey templates (M12, master spec §14 "journey templates"): the customer-facing shape of a journey, configured in the
 * Payload collection `journey-templates` and referenced by key from an objective (`journeyTemplateKey`, like
 * `questionSetKey`). A template names and explains each stage of the one journey state machine; it does NOT change the
 * state machine itself (stages, their order and their transitions stay in code and in the database CHECK on
 * portal.journeys.stage). Pure: no Payload or database import, so the admin validator and the portal use the same rules.
 */
export const ENGINE_STAGES = ['discover', 'clarify', 'recommend', 'validate', 'approve', 'deliver', 'measure'] as const
export type EngineStage = (typeof ENGINE_STAGES)[number]
/** Stages every journey passes through, so every template must name them (clarify is optional). */
export const REQUIRED_STAGES: EngineStage[] = ['discover', 'recommend', 'validate', 'approve', 'deliver', 'measure']
export const STAGE_OWNERS = ['customer', 'wigmore', 'joint'] as const
export type TemplateStage = { stage: EngineStage; label: string; summary?: string | null; owner?: (typeof STAGE_OWNERS)[number] | null }
export type JourneyTemplate = { key: string; title: string; stages: TemplateStage[] }
export const LABEL_MAX = 40
export const SUMMARY_MAX = 280

/** The built-in template: exactly the labels the portal showed before templates existed (seeded as `standard`). */
export const DEFAULT_TEMPLATE: JourneyTemplate = {
  key: 'standard', title: 'Standard journey',
  stages: [
    { stage: 'discover', label: 'Discovery', summary: 'Answer the questions that shape your recommendation. Save and come back at any time.', owner: 'customer' },
    { stage: 'recommend', label: 'Recommendation', summary: 'Review the recommended pathway, its assumptions and its gaps.', owner: 'joint' },
    { stage: 'validate', label: 'Draft proposal', summary: 'Scope, roadmap and fictional demonstration pricing are drafted for review.', owner: 'wigmore' },
    { stage: 'approve', label: 'Commercial review', summary: 'An authorised approver reviews the draft version before it is offered.', owner: 'wigmore' },
    { stage: 'deliver', label: 'Delivery', summary: 'Milestones are delivered and tracked here.', owner: 'joint' },
    { stage: 'measure', label: 'Measure', summary: 'Results are recorded against the baseline and verified.', owner: 'joint' },
  ],
}

/**
 * Admin validation (Payload field validator and seed): true, or the first problem in words an administrator can act on.
 * Every required stage once, in the engine's order, discover first; a label of 1–40 characters; a summary up to 280.
 */
export function validateStages(value: unknown): true | string {
  if (!Array.isArray(value) || value.length === 0) return 'Add the journey stages.'
  if (value.length > ENGINE_STAGES.length) return `At most ${ENGINE_STAGES.length} stages.`
  let last = -1
  const seen = new Set<string>()
  for (const [i, raw] of value.entries()) {
    const s = raw as Partial<TemplateStage> | null
    const at = ENGINE_STAGES.indexOf(s?.stage as EngineStage)
    if (at < 0) return `Stage ${i + 1}: choose one of ${ENGINE_STAGES.join(', ')}.`
    if (seen.has(s!.stage!)) return `Stage ${i + 1}: ${s!.stage} is listed twice.`
    if (at < last) return `Stage ${i + 1}: ${s!.stage} must come after ${ENGINE_STAGES[last]} (stages follow the journey order).`
    const label = typeof s!.label === 'string' ? s!.label.trim() : ''
    if (!label || label.length > LABEL_MAX) return `Stage ${i + 1}: a label of 1 to ${LABEL_MAX} characters is required.`
    if (s!.summary != null && (typeof s!.summary !== 'string' || s!.summary.length > SUMMARY_MAX)) return `Stage ${i + 1}: the summary is at most ${SUMMARY_MAX} characters.`
    if (s!.owner != null && !(STAGE_OWNERS as readonly string[]).includes(s!.owner)) return `Stage ${i + 1}: owner is customer, wigmore or joint.`
    seen.add(s!.stage!); last = at
  }
  if ((value[0] as TemplateStage).stage !== 'discover') return 'The first stage is discover.'
  const missing = REQUIRED_STAGES.filter((s) => !seen.has(s))
  if (missing.length) return `Every journey passes through ${missing.join(', ')}: name ${missing.length === 1 ? 'it' : 'them'} too.`
  return true
}

export type StageView = { stage: EngineStage; label: string; summary: string | null; owner: string | null; state: 'done' | 'current' | 'next' }
/**
 * The stage tracker for one journey: the template's stages, each done / current / next relative to the journey's stage.
 * A journey in a stage the template does not list (clarify when it is omitted) shows the listed stage before it as current;
 * a closed journey shows every stage done. An invalid or missing template falls back to the built-in one (fail safe: the
 * customer always sees the real stage, only the words change).
 */
export function journeyStages(t: JourneyTemplate | null | undefined, current: string): StageView[] {
  const tpl = t && validateStages(t.stages) === true ? t : DEFAULT_TEMPLATE
  const cur = current === 'closed' ? ENGINE_STAGES.length : ENGINE_STAGES.indexOf(current as EngineStage)
  const listed = tpl.stages.map((s) => ENGINE_STAGES.indexOf(s.stage))
  // The listed stage that stands for the current one: the same stage, else the nearest listed stage before it.
  const shown = current === 'closed' ? -1 : Math.max(...listed.filter((x) => x <= cur), -1)
  return tpl.stages.map((s, i) => ({ stage: s.stage, label: s.label.trim(), summary: s.summary?.trim() || null, owner: s.owner ?? null,
    state: listed[i] === shown ? 'current' : listed[i] < cur ? 'done' : 'next' }))
}
