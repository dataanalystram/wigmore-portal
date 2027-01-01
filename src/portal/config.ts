/**
 * Configuration reads from Payload (Local API, overrideAccess:false, synthetic runtime identity). Payload owns
 * configuration; it never sees tenant data (ADR-006).
 */
import { getPayload, type Payload } from 'payload'
import config from '../payload.config'
import { RUNTIME_USER } from '../access/payloadAccess'
import type { Rule } from '../engine/decision'
import type { Pathway } from '../engine/recommend'
import type { Package } from '../engine/commercial'
import type { QuestionSet } from '../engine/types'
import { validateStages, type JourneyTemplate } from '../engine/journeyTemplate'

let p: Promise<Payload> | undefined
export const payload = () => (p ??= getPayload({ config }))
const base = { overrideAccess: false, user: RUNTIME_USER as never, depth: 0, limit: 200, pagination: false } as const

export type Objective = { key: string; title: string; summary: string; keywords: string[]; products: string[]; questionSetKey: string; journeyTemplateKey: string; ontologyRef?: string }
export async function objectives(): Promise<Objective[]> {
  const r = await (await payload()).find({ ...base, collection: 'objectives', sort: 'sort' })
  return r.docs.map((d: any) => ({ key: d.key, title: d.title, summary: d.summary, keywords: d.keywords ?? [], products: d.products ?? [], questionSetKey: d.questionSetKey, journeyTemplateKey: d.journeyTemplateKey, ontologyRef: d.ontologyRef }))
}
export const objective = async (key: string) => (await objectives()).find((o) => o.key === key) ?? null

const toSet = (d: any): QuestionSet => ({ key: d.key, version: d.version, title: d.title, questions: (d.questions ?? []).map((q: any) => ({
  qid: q.qid, prompt: q.prompt, reason: q.reason, type: q.type, options: q.options ?? undefined, required: !!q.required, allowUnknown: !!q.allowUnknown, allowNA: !!q.allowNA,
  visibleWhen: q.visibleWhen ?? null, validation: q.validation ?? undefined, sensitivity: q.sensitivity, retention: q.retention, ontologyField: q.ontologyField ?? undefined,
  decision: q.decision, summaryGroup: q.summaryGroup, assumptionIfUnknown: q.assumptionIfUnknown ?? undefined })) })
/** Latest published version, or the exact pinned version a journey started with. */
export async function questionSet(key: string, version?: number): Promise<QuestionSet | null> {
  const r = await (await payload()).find({ ...base, collection: 'question-sets', where: { key: { equals: key }, ...(version ? { version: { equals: version } } : {}) }, sort: '-version', limit: 1 })
  return r.docs[0] ? toSet(r.docs[0]) : null
}

export async function pathways(): Promise<Pathway[]> {
  const r = await (await payload()).find({ ...base, collection: 'pathways' })
  return r.docs.map((d: any) => ({ key: d.key, objectiveKeys: d.objectiveKeys ?? [], title: d.title, why: d.why, conditions: d.conditions ?? null, priority: d.priority ?? 0, requires: d.requires ?? [],
    prerequisites: d.prerequisites ?? [], dependencies: d.dependencies ?? [], risks: d.risks ?? [], benefits: d.benefits ?? [], nextSteps: d.nextSteps ?? [], roadmap: d.roadmap ?? [], packageKey: d.packageKey, ontologyRef: d.ontologyRef }))
}

export const toRule = (d: any): Rule => ({ ruleId: d.ruleId, name: d.name, version: d.ruleVersion ?? 0, status: d.lifecycle === 'disabled' ? 'disabled' : d._status === 'published' ? 'published' : 'draft',
  trigger: d.trigger, conditions: d.conditions ?? null, priority: d.priority ?? 0, eligibility: d.eligibility ?? undefined, action: d.action, channel: d.channel, placement: d.placement ?? null, fallback: d.fallback ?? null,
  frequency: d.frequency ?? null, effectiveFrom: d.effectiveFrom ?? null, effectiveTo: d.effectiveTo ?? null, owner: d.owner })
/** Published rules for runtime. */
export async function rules(): Promise<Rule[]> {
  const r = await (await payload()).find({ ...base, collection: 'personalization-rules' })
  return r.docs.map(toRule)
}

export type Content = { key: string; title: string; body: string; kind: string; href?: string }
export async function content(keys?: string[]): Promise<Content[]> {
  const r = await (await payload()).find({ ...base, collection: 'content-variants', ...(keys ? { where: { key: { in: keys } } } : {}) })
  return r.docs.map((d: any) => ({ key: d.key, title: d.title, body: d.body, kind: d.kind, href: d.href ?? undefined }))
}
export type EngagementTemplate = { key: string; channel: 'portal' | 'in_app' | 'internal' | 'email'; purpose: 'transactional' | 'service' | 'marketing'; kind: 'message' | 'banner' | 'tooltip' | 'checklist' | 'notification' | 'card' | 'next_best_action'
  subject: string; body: string; anchor: string | null; ctaLabel: string | null; ctaHref: string | null; dismissible: boolean; steps: { key: string; label: string; done: unknown }[] }
const toTemplate = (d: any): EngagementTemplate => ({ key: d.key, channel: d.channel, purpose: d.purpose, kind: d.kind ?? 'message', subject: d.subject, body: d.body, anchor: d.anchor ?? null,
  ctaLabel: d.ctaLabel ?? null, ctaHref: d.ctaHref ?? null, dismissible: d.dismissible !== false, steps: Array.isArray(d.steps) ? d.steps : [] })
export async function engagementTemplate(key: string): Promise<EngagementTemplate | null> {
  const r = await (await payload()).find({ ...base, collection: 'engagement-templates', where: { key: { equals: key } }, limit: 1 })
  return r.docs[0] ? toTemplate(r.docs[0]) : null
}
export async function engagementTemplates(keys: string[]): Promise<EngagementTemplate[]> {
  if (!keys.length) return []
  const r = await (await payload()).find({ ...base, collection: 'engagement-templates', where: { key: { in: keys } } })
  return r.docs.map(toTemplate)
}
export async function pkg(key: string): Promise<Package | null> {
  const r = await (await payload()).find({ ...base, collection: 'packages', where: { key: { equals: key } }, limit: 1 })
  const d: any = r.docs[0]
  return d ? { key: d.key, name: d.name, fictional: d.fictional, lines: (d.lines ?? []).map((l: any) => ({ activity: l.activity, days: l.days, dayRateEur: l.dayRateEur })) } : null
}

/**
 * M12: the published journey template with this key (collection journey-templates), or null. A template that does not
 * pass the stage rules is treated as missing, so the portal falls back to the built-in one (src/engine/journeyTemplate.ts).
 */
export async function journeyTemplate(key: string | null | undefined): Promise<JourneyTemplate | null> {
  if (!key) return null
  const r = await (await payload()).find({ ...base, collection: 'journey-templates', where: { key: { equals: key } }, limit: 1 })
  const d: any = r.docs[0]
  if (!d) return null
  const stages = (d.stages ?? []).map((s: any) => ({ stage: s.stage, label: s.label, summary: s.summary ?? null, owner: s.owner ?? null }))
  return validateStages(stages) === true ? { key: d.key, title: d.title, stages } : null
}
