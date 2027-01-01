/**
 * M12 unit tests: Decepticon-method review findings that are pure (docs/SECURITY-REVIEW.md F15 and hardening H1) and the
 * journey-template engine and collection (master spec §14). Run: npx tsx --test scripts/unit-m12-test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeParse, v } from '../src/lib/validate'
import { ContentVariants, JourneyTemplates, validators } from '../src/collections/config'
import { DEFAULT_TEMPLATE, ENGINE_STAGES, journeyStages, validateStages, type JourneyTemplate } from '../src/engine/journeyTemplate'

// ---------------------------------------------------------------- F15: strict objects and inherited property names
test('F15 strict objects: an inherited property name (constructor, toString, __proto__, …) is an unexpected field, not silently dropped', () => {
  const s = v.object({ action: v.enum(['submit'] as const) })
  for (const k of ['constructor', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', '__proto__']) {
    const raw = JSON.parse(`{"action":"submit","${k}":{"isAdmin":true}}`)
    const r = safeParse(s, raw)
    assert.equal(r.success, false, `${k}: accepted by the strict object (mass-assignment guard bypassed)`)
    if (!r.success) assert.match(r.issue, /unexpected field/, k)
  }
  assert.equal(safeParse(s, { action: 'submit' }).success, true, 'the declared field alone is still accepted')
  // Optional declared fields keep working when absent or present.
  const o = v.object({ a: v.optional(v.string({ max: 5 })) })
  assert.equal(safeParse(o, {}).success, true)
  assert.equal(safeParse(o, { a: 'x' }).success, true)
})

test('F15 records and parsing never touch Object.prototype (prototype pollution)', () => {
  const r = safeParse(v.record(v.unknown(), { maxKeys: 5, keyMax: 40 }), JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}}}'))
  assert.equal(r.success, true)
  assert.equal(({} as Record<string, unknown>).polluted, undefined, 'Object.prototype unchanged')
  assert.equal(Object.getPrototypeOf(r.success ? r.data : {}), Object.prototype)
})

// ---------------------------------------------------------------- H1: content-variant links are portal paths only
test('H1 content variants: href accepts a portal path only (no external, javascript: or protocol-relative link), like engagement CTAs', () => {
  const href = (ContentVariants.fields as { name?: string; validate?: (v: unknown) => unknown }[]).find((f) => f.name === 'href')
  assert.equal(typeof href?.validate, 'function', 'content-variants.href has a validator')
  for (const bad of ['javascript:alert(1)', 'https://phish.example.test/login', '//phish.example.test', 'data:text/html,x', '/\\phish.example.test'])
    assert.notEqual(href!.validate!(bad), true, `${bad} refused`)
  for (const ok of ['/explore/improve-education', '/workspace', '', null, undefined]) assert.equal(href!.validate!(ok), true, `${String(ok)} accepted`)
  assert.equal(validators.ctaHref('/workspace'), true)
})

// ---------------------------------------------------------------- journey templates (§14)
const tpl = (stages: unknown[]): JourneyTemplate => ({ key: 'x', title: 'X', stages: stages as never })
const std = DEFAULT_TEMPLATE.stages

test('journey templates: the built-in template is valid and keeps the labels the portal showed before templates existed', () => {
  assert.equal(validateStages(std), true)
  assert.deepEqual(std.map((s) => s.label), ['Discovery', 'Recommendation', 'Draft proposal', 'Commercial review', 'Delivery', 'Measure'])
})

test('journey templates: validation refuses missing, duplicated, out-of-order, unknown and over-long stages', () => {
  assert.match(String(validateStages([])), /Add the journey stages/)
  assert.match(String(validateStages(std.filter((s) => s.stage !== 'approve'))), /approve/, 'a required stage cannot be left out')
  assert.match(String(validateStages([std[0], std[0], ...std.slice(1)])), /twice/)
  assert.match(String(validateStages([std[0], std[2], std[1], ...std.slice(3)])), /must come after/)
  assert.match(String(validateStages([{ ...std[0], stage: 'closed' }, ...std.slice(1)])), /choose one of/)
  assert.match(String(validateStages([{ ...std[0], label: ' ' }, ...std.slice(1)])), /label of 1 to 40/)
  assert.match(String(validateStages([{ ...std[0], label: 'x'.repeat(41) }, ...std.slice(1)])), /label of 1 to 40/)
  assert.match(String(validateStages([{ ...std[0], summary: 'x'.repeat(281) }, ...std.slice(1)])), /at most 280/)
  assert.match(String(validateStages([{ ...std[0], owner: 'partner' }, ...std.slice(1)])), /owner/)
  assert.equal(validateStages([std[0], { stage: 'clarify', label: 'Scoping call', summary: null }, ...std.slice(1)]), true, 'clarify is optional and allowed in order')
  assert.equal(ENGINE_STAGES.length, 7)
})

test('journey templates: the stage tracker marks done / current / next from the journey stage, with fallbacks that never hide the real stage', () => {
  const t = tpl([std[0], { stage: 'clarify', label: 'Scoping call', summary: 'A 30-minute call.' }, ...std.slice(1)])
  const at = (stage: string, x: JourneyTemplate | null = t) => journeyStages(x, stage).map((s) => `${s.stage}:${s.state}`).join(' ')
  assert.equal(at('discover'), 'discover:current clarify:next recommend:next validate:next approve:next deliver:next measure:next')
  assert.equal(at('clarify'), 'discover:done clarify:current recommend:next validate:next approve:next deliver:next measure:next')
  assert.equal(at('approve'), 'discover:done clarify:done recommend:done validate:done approve:current deliver:next measure:next')
  assert.equal(at('closed'), 'discover:done clarify:done recommend:done validate:done approve:done deliver:done measure:done')
  // A template without clarify: a journey in clarify shows discovery as current.
  assert.equal(at('clarify', DEFAULT_TEMPLATE), 'discover:current recommend:next validate:next approve:next deliver:next measure:next')
  // Missing or invalid template → the built-in one (the words change, the stage never does).
  assert.deepEqual(journeyStages(null, 'deliver').map((s) => s.label), std.map((s) => s.label))
  assert.deepEqual(journeyStages(tpl([std[1]]), 'deliver').map((s) => s.label), std.map((s) => s.label))
  assert.equal(journeyStages(t, 'clarify')[1].summary, 'A 30-minute call.')
})

test('journey templates: Payload collection has drafts and versions, admin-only writes, runtime reads published only, and the stage validator wired', () => {
  const c = JourneyTemplates as unknown as { slug: string; versions: { drafts: unknown }; access: Record<string, (a: unknown) => unknown>; fields: { name?: string; type?: string; validate?: (v: unknown) => unknown; fields?: { name: string; options?: unknown[] }[] }[] }
  assert.equal(c.slug, 'journey-templates')
  assert.ok(c.versions?.drafts, 'drafts on')
  const req = (roles: string[] | null) => ({ req: { user: roles ? { id: 1, collection: 'users', roles } : null, context: {} } })
  assert.equal(c.access.read(req(null)), false, 'anonymous REST read refused')
  assert.deepEqual(c.access.read(req(['portal_runtime'])), { _status: { equals: 'published' } }, 'the portal runtime reads published templates only')
  assert.equal(c.access.read(req(['editor'])), true)
  for (const op of ['create', 'update', 'delete']) { assert.equal(c.access[op](req(['editor'])), false, `editor ${op}`); assert.equal(c.access[op](req(['experience_admin'])), true, `admin ${op}`) }
  const stages = c.fields.find((f) => f.name === 'stages')!
  assert.equal(stages.type, 'array')
  assert.equal(stages.validate!(std), true)
  assert.match(String(stages.validate!(std.slice(0, 2))), /approve|validate|deliver/)
  assert.deepEqual(stages.fields!.find((f) => f.name === 'stage')!.options, [...ENGINE_STAGES])
  assert.ok(c.fields.some((f) => f.name === 'key'), 'keyed like every configuration collection')
})
