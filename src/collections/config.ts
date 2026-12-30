import type { CollectionConfig, Field } from 'payload'
import { z } from 'zod'
import { adminField, hasRole, isAdmin, isEditorOrAdmin, publishedOrStaff, runtimeOrStaff } from '../access/payloadAccess'
import { ALLOWED_ACTIONS, TRIGGERS } from '../engine/decision'

const conditionSchema: z.ZodType = z.lazy(() => z.union([
  z.object({ all: z.array(conditionSchema) }).strict(),
  z.object({ any: z.array(conditionSchema) }).strict(),
  z.object({ not: conditionSchema }).strict(),
  z.object({ q: z.string().min(1), op: z.enum(['eq', 'neq', 'in', 'includes', 'answered', 'unknown', 'gt', 'gte', 'lt', 'lte', 'exists']), value: z.unknown().optional() }).strict(),
  z.object({ ctx: z.string().min(1), op: z.enum(['eq', 'neq', 'in', 'includes', 'gt', 'gte', 'lt', 'lte', 'exists']), value: z.unknown().optional() }).strict(),
]))
export const actionSchema = z.object({ type: z.enum(ALLOWED_ACTIONS), label: z.string().max(120).optional(), href: z.string().regex(/^(\/(?!\/)[\w\-/#?=&.]*|\{\{(resumeHref|journeyHref)\}\}[\w\-/#?=&.]*)$/, 'internal path or {{resumeHref}}/{{journeyHref}} only').optional(), contentKey: z.string().optional(), templateKey: z.string().optional() }).strict()
const jsonValidator = (schema: z.ZodType, optional = true) => (v: unknown) => {
  if (v === null || v === undefined || v === '') return optional ? true : 'Required'
  const r = schema.safeParse(v)
  return r.success ? true : `Invalid: ${r.error.issues[0]?.message ?? 'shape'}`
}
export const validators = { condition: jsonValidator(conditionSchema), action: jsonValidator(actionSchema, false), fallback: jsonValidator(actionSchema) }

const key: Field = { name: 'key', type: 'text', required: true, unique: true, index: true, admin: { description: 'Stable identifier used by journeys and logs. Do not rename once published.' } }
const ontologyRef: Field = { name: 'ontologyRef', type: 'text', admin: { position: 'sidebar', description: 'Reference to the Axiom ontology concept. Placeholder until the ontology owner confirms names (Requires Mark).' } }
const owner: Field = { name: 'owner', type: 'text', admin: { position: 'sidebar' } }
const configCollection = (c: Omit<CollectionConfig, 'versions' | 'access'> & { access?: CollectionConfig['access'] }): CollectionConfig => ({
  versions: { drafts: true, maxPerDoc: 50 },
  access: { read: publishedOrStaff, create: isAdmin, update: isAdmin, delete: isAdmin, readVersions: isAdmin, ...c.access },
  ...c, admin: { group: 'Experience', ...c.admin },
})

export const Objectives = configCollection({
  slug: 'objectives', admin: { useAsTitle: 'title', defaultColumns: ['title', 'key', '_status'] },
  fields: [key, { name: 'title', type: 'text', required: true }, { name: 'summary', type: 'textarea', required: true },
    { name: 'keywords', type: 'text', hasMany: true, admin: { description: 'Deterministic classification of free-text objectives.' } },
    { name: 'products', type: 'select', hasMany: true, options: ['skilljar', 'gainsight-cs', 'staircase'] },
    { name: 'questionSetKey', type: 'text', required: true }, { name: 'journeyTemplateKey', type: 'text', required: true },
    { name: 'sort', type: 'number', defaultValue: 0 }, ontologyRef, owner],
})

export const QuestionSets = configCollection({
  slug: 'question-sets', admin: { useAsTitle: 'title', defaultColumns: ['title', 'key', 'version', '_status'] },
  fields: [
    { name: 'key', type: 'text', required: true, index: true }, { name: 'version', type: 'number', required: true, min: 1, admin: { description: 'Increment for any change that alters meaning. Journeys pin key@version.' } },
    { name: 'title', type: 'text', required: true },
    { name: 'questions', type: 'array', required: true, minRows: 1, fields: [
      { name: 'qid', type: 'text', required: true }, { name: 'prompt', type: 'text', required: true }, { name: 'reason', type: 'text', required: true, admin: { description: 'Why we ask (shown to the customer).' } },
      { name: 'type', type: 'select', required: true, options: ['single', 'multi', 'text', 'number', 'date'] },
      { name: 'options', type: 'json', admin: { description: '[{"value":"skilljar","label":"Skilljar"}]' } },
      { name: 'required', type: 'checkbox', defaultValue: true }, { name: 'allowUnknown', type: 'checkbox', defaultValue: true }, { name: 'allowNA', type: 'checkbox', defaultValue: false },
      { name: 'visibleWhen', type: 'json', validate: validators.condition, admin: { description: 'Condition, e.g. {"q":"lms_status","op":"eq","value":"skilljar"}' } },
      { name: 'validation', type: 'json' },
      { name: 'sensitivity', type: 'select', required: true, defaultValue: 'internal', options: ['public', 'internal', 'confidential'] },
      { name: 'retention', type: 'text', required: true, defaultValue: 'until-journey-closed' },
      { name: 'ontologyField', type: 'text' }, { name: 'decision', type: 'text', required: true, admin: { description: 'The decision or workflow this answer feeds.' } },
      { name: 'summaryGroup', type: 'select', required: true, options: ['objective', 'requirements', 'systems', 'constraints', 'success', 'timeline', 'context'] },
      { name: 'assumptionIfUnknown', type: 'text' },
    ] }, owner],
  hooks: { beforeValidate: [({ data }) => { const ids = (data?.questions ?? []).map((q: { qid: string }) => q.qid); if (new Set(ids).size !== ids.length) throw new Error('Question ids (qid) must be unique within a set'); return data }] },
})

export const Pathways = configCollection({
  slug: 'pathways', admin: { useAsTitle: 'title', description: 'Seeded recommendation knowledge. Replaceable by Axiom (ADR-007).' },
  fields: [key, { name: 'title', type: 'text', required: true }, { name: 'objectiveKeys', type: 'text', hasMany: true, required: true },
    { name: 'why', type: 'textarea', required: true }, { name: 'conditions', type: 'json', validate: validators.condition }, { name: 'priority', type: 'number', defaultValue: 0 },
    { name: 'requires', type: 'text', hasMany: true }, { name: 'prerequisites', type: 'json' }, { name: 'dependencies', type: 'json' }, { name: 'risks', type: 'json' },
    { name: 'benefits', type: 'json' }, { name: 'nextSteps', type: 'json' }, { name: 'roadmap', type: 'json', required: true }, { name: 'packageKey', type: 'text' }, ontologyRef],
})

export const PersonalizationRules = configCollection({
  slug: 'personalization-rules', access: { read: runtimeOrStaff },
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'ruleId', 'ruleVersion', 'lifecycle', 'priority', '_status'], description: 'Draft → Simulate (/internal/rules) → Publish → Monitor → Disable or roll back.' },
  fields: [
    { name: 'ruleId', type: 'text', required: true, unique: true, index: true }, { name: 'name', type: 'text', required: true }, { name: 'description', type: 'textarea' },
    { name: 'ruleVersion', type: 'number', defaultValue: 0, access: { update: () => false }, admin: { readOnly: true, position: 'sidebar', description: 'Incremented on every publish; recorded in decision logs.' } },
    { name: 'lifecycle', type: 'select', defaultValue: 'active', options: ['active', 'disabled'], admin: { position: 'sidebar' } },
    { name: 'trigger', type: 'select', required: true, options: [...TRIGGERS] },
    { name: 'conditions', type: 'json', validate: validators.condition }, { name: 'priority', type: 'number', required: true, defaultValue: 0 },
    { name: 'eligibility', type: 'json', admin: { description: '{"roles":["customer"],"stages":["discover"],"orgKinds":["customer"]}' } },
    { name: 'action', type: 'json', required: true, validate: validators.action }, { name: 'channel', type: 'select', required: true, defaultValue: 'portal', options: ['portal', 'internal', 'email'] },
    { name: 'fallback', type: 'json', validate: validators.fallback }, { name: 'frequency', type: 'json', admin: { description: '{"cap":1,"windowHours":168}' } },
    { name: 'effectiveFrom', type: 'date' }, { name: 'effectiveTo', type: 'date' }, { name: 'rolledBackFrom', type: 'number', admin: { readOnly: true, position: 'sidebar' } }, owner,
  ],
  hooks: { beforeChange: [({ data, originalDoc }) => {
    // Publishing an edit creates a new immutable rule version (board 17). Drafts keep the published number.
    if (data._status === 'published') data.ruleVersion = Number(originalDoc?.ruleVersion ?? 0) + 1
    else data.ruleVersion = Number(originalDoc?.ruleVersion ?? 0)
    return data
  }] },
})

export const ContentVariants = configCollection({
  slug: 'content-variants', access: { create: isEditorOrAdmin, update: isEditorOrAdmin },
  admin: { useAsTitle: 'title' },
  fields: [key, { name: 'title', type: 'text', required: true }, { name: 'body', type: 'textarea', required: true }, { name: 'audience', type: 'text' },
    { name: 'kind', type: 'select', options: ['guide', 'catalogue', 'resource', 'case-study', 'prompt'], defaultValue: 'guide' }, { name: 'href', type: 'text' }],
})

export const EngagementTemplates = configCollection({
  slug: 'engagement-templates', access: { read: runtimeOrStaff }, admin: { useAsTitle: 'key' },
  fields: [key, { name: 'channel', type: 'select', required: true, options: ['portal', 'internal', 'email'] },
    { name: 'purpose', type: 'select', required: true, options: ['transactional', 'service', 'marketing'], admin: { description: 'marketing requires explicit consent (none seeded).' } },
    { name: 'subject', type: 'text', required: true }, { name: 'body', type: 'textarea', required: true, admin: { description: 'Placeholders: {{name}} {{objective}} {{link}}' } }],
})

export const Packages = configCollection({
  slug: 'packages', access: { read: runtimeOrStaff }, admin: { useAsTitle: 'name', description: 'FICTIONAL demonstration packages only (prompt §16).' },
  fields: [key, { name: 'name', type: 'text', required: true },
    { name: 'fictional', type: 'checkbox', required: true, defaultValue: true, access: { update: () => false }, validate: (v: unknown) => (v === true ? true : 'Only fictional packages are allowed in the prototype') },
    { name: 'lines', type: 'array', fields: [{ name: 'activity', type: 'text', required: true }, { name: 'days', type: 'number', required: true, min: 0 }, { name: 'dayRateEur', type: 'number', required: true, min: 0 }] }],
})

export const Users: CollectionConfig = {
  slug: 'users', auth: { tokenExpiration: 8 * 3600, maxLoginAttempts: 5, lockTime: 15 * 60 * 1000 },
  admin: { useAsTitle: 'email', group: 'Administration' },
  access: { read: ({ req }) => (hasRole(req.user, 'experience_admin') ? true : req.user ? { id: { equals: req.user.id } } : false), create: isAdmin, update: isAdmin, delete: isAdmin, admin: ({ req }) => hasRole(req.user, 'experience_admin', 'editor') },
  fields: [{ name: 'roles', type: 'select', hasMany: true, required: true, defaultValue: ['editor'], options: ['experience_admin', 'editor'], access: { update: adminField, create: adminField }, saveToJWT: true }],
}
