import { APIError, Forbidden, type CollectionBeforeOperationHook, type CollectionConfig, type Field } from 'payload'
import { safeParse, v, type V } from '../lib/validate'
import { adminField, hasRole, isAdmin, isEditorOrAdmin, publishedOrStaff, runtimeOrStaff } from '../access/payloadAccess'
import { clientKey, rateLimited } from '../lib/publicRateLimit'
import { ALLOWED_ACTIONS, CHANNELS, PLACEMENTS, TRIGGERS } from '../engine/decision'
import { ENGINE_STAGES, LABEL_MAX, STAGE_OWNERS, SUMMARY_MAX, validateStages } from '../engine/journeyTemplate'

const OPS = ['eq', 'neq', 'in', 'includes', 'answered', 'unknown', 'gt', 'gte', 'lt', 'lte', 'exists'] as const
const conditionSchema: V<unknown> = v.lazy(() => v.union([
  v.object({ all: v.array(conditionSchema, { max: 20 }) }), v.object({ any: v.array(conditionSchema, { max: 20 }) }), v.object({ not: conditionSchema }),
  v.object({ q: v.string({ min: 1, max: 60 }), op: v.enum(OPS), value: v.optional(v.unknown()) }),
  v.object({ ctx: v.string({ min: 1, max: 40 }), op: v.enum(OPS), value: v.optional(v.unknown()) }),
]))
export const actionSchema = v.object({ type: v.enum(ALLOWED_ACTIONS), label: v.optional(v.string({ max: 120 })), href: v.optional(v.string({ max: 200, pattern: /^(\/(?!\/)[\w\-/#?=&.]*|\{\{(resumeHref|journeyHref|delayedHref|approvedHref)\}\}[\w\-/#?=&.]*)$/ })), contentKey: v.optional(v.string({ max: 80 })), templateKey: v.optional(v.string({ max: 80 })), templateKeys: v.optional(v.array(v.string({ max: 80 }), { max: 6 })), placement: v.optional(v.enum(PLACEMENTS)) })
const jsonValidator = (schema: V<unknown>, optional = true) => (val: unknown) => {
  if (val === null || val === undefined || val === '') return optional ? true : 'Required'
  const r = safeParse(schema, val)
  return r.success ? true : `Invalid: ${r.issue}`
}
// M10: frequency controls, audience/eligibility and checklist steps are validated JSON, so an administrator configures
// them in Payload without code changes and a malformed value is refused on save.
const roleList = v.array(v.string({ max: 40 }), { max: 10 })
export const frequencySchema = v.object({ cap: v.number({ min: 1, max: 1000, int: true }), windowHours: v.number({ min: 1, max: 24 * 366, int: true }), perUser: v.optional(v.boolean()),
  cooldownHours: v.optional(v.number({ min: 0, max: 24 * 366, int: true })), maxImpressions: v.optional(v.number({ min: 0, max: 100000, int: true })), suppressAfterDismiss: v.optional(v.boolean()) })
export const eligibilitySchema = v.object({ roles: v.optional(roleList), stages: v.optional(roleList), orgKinds: v.optional(roleList), consent: v.optional(v.nullable(v.enum(['performance'] as const))) })
const stepsSchema = v.array(v.object({ key: v.string({ min: 1, max: 40 }), label: v.string({ min: 1, max: 120 }), done: conditionSchema }), { max: 12 })
const ctaHrefPattern = /^(\/(?!\/)[\w\-/#?=&.]*|\{\{(resumeHref|journeyHref|delayedHref|approvedHref)\}\}[\w\-/#?=&.]*)$/
const portalPathPattern = /^\/(?!\/)[\w\-/#?=&.]*$/
export const validators = { condition: jsonValidator(conditionSchema), action: jsonValidator(actionSchema, false), fallback: jsonValidator(actionSchema),
  frequency: jsonValidator(frequencySchema), eligibility: jsonValidator(eligibilitySchema), steps: jsonValidator(stepsSchema),
  /** Security H1: a portal path only (no scheme, no //host, no backslash), for links that never take a placeholder. */
  path: (val: unknown) => (val === null || val === undefined || val === '' ? true : typeof val === 'string' && val.length <= 200 && portalPathPattern.test(val) ? true : 'Use a portal path that starts with a single / (for example /explore/improve-education)'),
  ctaHref: (val: unknown) => (val === null || val === undefined || val === '' ? true : typeof val === 'string' && val.length <= 200 && ctaHrefPattern.test(val) ? true : 'Use a portal path (/…) or a {{journeyHref}}-style placeholder') }

const key: Field = { name: 'key', type: 'text', required: true, unique: true, index: true, admin: { description: 'Stable identifier used by journeys and logs. Do not rename once published.' } }
const ontologyRef: Field = { name: 'ontologyRef', type: 'text', admin: { position: 'sidebar', description: 'Reference to the Axiom ontology concept. Placeholder until the ontology owner confirms names (Requires Mark).' } }
const owner: Field = { name: 'owner', type: 'text', admin: { position: 'sidebar' } }
const configCollection = (c: Omit<CollectionConfig, 'versions' | 'access'> & { access?: CollectionConfig['access'] }): CollectionConfig => ({
  // validate: drafts are validated too, so an invalid condition or action is refused on Save draft, not only on publish
  // (a draft is simulated in the rule console, so it must be well formed). M11 item 5.
  versions: { drafts: { validate: true }, maxPerDoc: 50 },
  ...c,
  // Security pass F10: `access` must come AFTER `...c`. It used to come before, so a collection that overrode one operation
  // (`access: { read: runtimeOrStaff }`) replaced the whole object, and Payload's default for the missing operations
  // (any signed-in Payload user) let an editor create, update and delete rules, templates and packages.
  access: { read: publishedOrStaff, create: isAdmin, update: isAdmin, delete: isAdmin, readVersions: isAdmin, ...c.access },
  admin: { group: 'Experience', ...c.admin },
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

/**
 * Journey templates (M12; master spec §14): the customer-facing stages of a journey (label, what happens, who owns it) for
 * the objectives that name this template by key (`journeyTemplateKey`, like `questionSetKey`). Drafts and versions as
 * every configuration collection; only an experience administrator writes (configCollection access); the portal runtime
 * reads published templates only. The journey state machine itself is not configurable here (src/engine/journeyTemplate.ts).
 */
export const JourneyTemplates = configCollection({
  slug: 'journey-templates', access: { read: runtimeOrStaff },
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'key', '_status'], description: 'Stage names and explanations customers see on a journey. Objectives reference a template by key.' },
  fields: [key, { name: 'title', type: 'text', required: true }, { name: 'description', type: 'textarea' },
    { name: 'stages', type: 'array', required: true, minRows: 1, maxRows: ENGINE_STAGES.length, validate: (val: unknown) => validateStages(val),
      admin: { description: 'Every journey passes through discover, recommend, validate, approve, deliver and measure, in that order (clarify is optional).' },
      fields: [
        { name: 'stage', type: 'select', required: true, options: [...ENGINE_STAGES] },
        { name: 'label', type: 'text', required: true, maxLength: LABEL_MAX },
        { name: 'summary', type: 'textarea', maxLength: SUMMARY_MAX, admin: { description: 'What happens in this stage, in the customer’s words.' } },
        { name: 'owner', type: 'select', options: [...STAGE_OWNERS] },
      ] },
    owner],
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
    { name: 'eligibility', type: 'json', validate: validators.eligibility, admin: { description: 'Audience and eligibility: {"roles":["customer"],"stages":["discover"],"orgKinds":["customer"],"consent":"performance"}. consent=performance: the rule uses behavioural data and is eligible only with performance-cookie consent.' } },
    { name: 'action', type: 'json', required: true, validate: validators.action }, { name: 'channel', type: 'select', required: true, defaultValue: 'portal', options: [...CHANNELS] },
    { name: 'placement', type: 'select', options: [...PLACEMENTS], admin: { description: 'Where the selected experience shows: next_action and content are the overview slots; banner, tooltip, checklist, card and notification are in-app engagement placements. Empty: derived from the action type.' } },
    { name: 'fallback', type: 'json', validate: validators.fallback }, { name: 'frequency', type: 'json', validate: validators.frequency, admin: { description: 'Frequency controls: {"cap":1,"windowHours":168,"perUser":true,"cooldownHours":24,"maxImpressions":5,"suppressAfterDismiss":true}' } },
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
    { name: 'kind', type: 'select', options: ['guide', 'catalogue', 'resource', 'case-study', 'prompt'], defaultValue: 'guide' }, { name: 'href', type: 'text', validate: validators.path }],
})

export const EngagementTemplates = configCollection({
  slug: 'engagement-templates', access: { read: runtimeOrStaff }, admin: { useAsTitle: 'key' },
  fields: [key, { name: 'channel', type: 'select', required: true, options: [...CHANNELS] },
    { name: 'purpose', type: 'select', required: true, options: ['transactional', 'service', 'marketing'], admin: { description: 'marketing requires explicit consent (none seeded).' } },
    // M10 in-app engagement: one template model for messages and in-app components, reusable across journeys.
    { name: 'kind', type: 'select', defaultValue: 'message', options: ['message', 'banner', 'tooltip', 'checklist', 'notification', 'card', 'next_best_action'], admin: { description: 'How the template renders. message: inbox/email/internal notice; the others are in-app components chosen by a rule with action show_engagement.' } },
    { name: 'subject', type: 'text', required: true }, { name: 'body', type: 'textarea', required: true, admin: { description: 'Placeholders: {{name}} {{objective}} {{link}}' } },
    { name: 'anchor', type: 'text', admin: { description: 'Tooltip: the workspace module it explains (e.g. outcomes, journeys). Internal notice: its audience (consultant or gainsight_ae).' } },
    { name: 'ctaLabel', type: 'text' }, { name: 'ctaHref', type: 'text', validate: validators.ctaHref },
    { name: 'dismissible', type: 'checkbox', defaultValue: true },
    { name: 'steps', type: 'json', validate: validators.steps, admin: { description: 'Checklist only: [{"key":"objective","label":"Choose an objective","done":{"ctx":"activeJourneys","op":"gt","value":0}}]' } }],
})

export const Packages = configCollection({
  slug: 'packages', access: { read: runtimeOrStaff }, admin: { useAsTitle: 'name', description: 'FICTIONAL demonstration packages only (prompt §16).' },
  fields: [key, { name: 'name', type: 'text', required: true },
    { name: 'fictional', type: 'checkbox', required: true, defaultValue: true, access: { update: () => false }, validate: (v: unknown) => (v === true ? true : 'Only fictional packages are allowed in the prototype') },
    { name: 'lines', type: 'array', fields: [{ name: 'activity', type: 'text', required: true }, { name: 'days', type: 'number', required: true, min: 0 }, { name: 'dayRateEur', type: 'number', required: true, min: 0 }] }],
})

/**
 * No self-registration, not even the first user (security pass, docs/SECURITY-REVIEW.md F1). Payload's first-register
 * (`POST /api/users/first-register`, the /admin/create-first-user form) creates a user with overrideAccess while the
 * users table is empty, which bypasses `create: isAdmin` and the roles field access. On any deployment whose seed did not
 * create the admin (SEED_ADMIN_PASSWORD unset: the CI test job, docker compose, README path B) anyone who reached /admin
 * could make themselves an experience_admin. A user is now created only by a signed-in experience_admin, or by the seed
 * (local API, context.seedAdmin).
 */
export const refuseUnauthenticatedUserCreate: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (operation === 'create' && !hasRole(req.user, 'experience_admin') && req.context?.seedAdmin !== true) throw new Forbidden(req.t)
  return args
}

/**
 * Per-client throttle on Payload's unauthenticated auth operations (security pass F6). maxLoginAttempts/lockTime lock ONE
 * account after 5 failures; it does not stop one client spraying a common password across many accounts, or flooding
 * forgot-password. Key: the salted client hash (src/lib/publicRateLimit.ts clientKey: a trusted proxy's address, else one
 * shared bucket for direct traffic, which fails closed). Best-effort per instance; a global limit is an edge control
 * (Requires Mark).
 */
export const AUTH_OP_LIMIT = { max: 20, windowMs: 10 * 60 * 1000 }
const THROTTLED_AUTH_OPS = new Set(['login', 'forgotPassword', 'resetPassword', 'unlock'])
export const throttleAuthOperations: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (THROTTLED_AUTH_OPS.has(operation)) {
    const headers = req.headers instanceof Headers ? req.headers : new Headers()
    if (rateLimited(`payload-auth:${clientKey(headers, null)}`, AUTH_OP_LIMIT.max, AUTH_OP_LIMIT.windowMs)) throw new APIError('Too many attempts. Try again later.', 429)
  }
  return args
}

/** Payload admin lockout (security pass): 5 failed logins lock the account for 15 minutes. Asserted by unit-security and e2e-admin. */
export const USERS_AUTH = { tokenExpiration: 8 * 3600, maxLoginAttempts: 5, lockTime: 15 * 60 * 1000,
  // F11: the Payload admin cookie is Secure on https origins and never sent on cross-site requests.
  cookies: { secure: (process.env.PORTAL_ORIGIN ?? '').startsWith('https://'), sameSite: 'Strict' as const } }

export const Users: CollectionConfig = {
  slug: 'users', auth: { ...USERS_AUTH },
  hooks: { beforeOperation: [throttleAuthOperations, refuseUnauthenticatedUserCreate] },
  admin: { useAsTitle: 'email', group: 'Administration' },
  access: { read: ({ req }) => (hasRole(req.user, 'experience_admin') ? true : req.user ? { id: { equals: req.user.id } } : false), create: isAdmin, update: isAdmin, delete: isAdmin, admin: ({ req }) => hasRole(req.user, 'experience_admin', 'editor') },
  fields: [{ name: 'roles', type: 'select', hasMany: true, required: true, defaultValue: ['editor'], options: ['experience_admin', 'editor'], access: { update: adminField, create: adminField }, saveToJWT: true }],
}
