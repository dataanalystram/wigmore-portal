/**
 * Rule lifecycle from the portal's rule console (board 17): edit as draft → simulate → publish → disable / roll back.
 * Writes go through Payload's Local API with overrideAccess:false and an experience_admin identity, so Payload's own
 * access rules and the ruleVersion hook still apply. Simulations use synthetic context only (no customer data).
 */
import { decide, placementOf, TRIGGERS, type Exposure, type Placement, type Trigger } from '../engine/decision'
import { payload, toRule } from './config'
import type { Actor } from './types'
import { has } from './types'
import { HttpError } from './services'
import * as repo from './repo'

const adminUser = (a: Actor) => ({ id: 0, collection: 'users', email: `${a.subject}@portal.local`, roles: ['experience_admin'] }) as never
const requireAdmin = (a: Actor) => { if (!has(a, 'experience_admin')) throw new HttpError(403, 'Experience administrators only.') }

export async function listRules(a: Actor) {
  requireAdmin(a)
  const p = await payload()
  const r = await p.find({ collection: 'personalization-rules', draft: true, overrideAccess: false, user: adminUser(a), limit: 200, pagination: false, sort: 'ruleId' })
  const published = await p.find({ collection: 'personalization-rules', draft: false, overrideAccess: false, user: adminUser(a), limit: 200, pagination: false })
  const pub = new Map(published.docs.map((d: any) => [d.ruleId, d]))
  return r.docs.map((d: any) => ({ id: d.id, draft: toRule(d), published: pub.has(d.ruleId) && (pub.get(d.ruleId) as any)._status === 'published' ? toRule(pub.get(d.ruleId)) : null, hasUnpublished: d._status === 'draft', updatedAt: d.updatedAt }))
}

/**
 * Preview: evaluate published (or draft) rules against SYNTHETIC context. Optional placement narrows to one slot, as at
 * runtime; optional exposure simulates frequency history (impressions, dismissals, earlier selections). The answer lists
 * every rule with condition-by-condition checks, so an administrator sees why each rule matched or did not.
 */
export async function simulate(a: Actor, input: { trigger: Trigger; ctx: Record<string, unknown>; answers: Record<string, { state: 'answered' | 'unknown' | 'not_applicable'; value: unknown }>; includeDrafts: boolean; placement?: Placement; exposure?: Record<string, Exposure> }) {
  requireAdmin(a)
  if (!TRIGGERS.includes(input.trigger)) throw new HttpError(422, 'Unknown trigger.')
  const rows = await listRules(a)
  let rules = rows.map((r) => (input.includeDrafts ? r.draft : r.published)).filter(Boolean) as ReturnType<typeof toRule>[]
  if (input.placement) rules = rules.filter((r) => placementOf(r) === input.placement)
  const d = decide({ trigger: input.trigger, authorized: true, ctx: input.ctx as never, answers: input.answers as never, rules, includeDrafts: input.includeDrafts, exposure: input.exposure })
  const correlationId = await repo.tx(a, (t) => repo.logDecision(t, a, null, null, { trigger: input.trigger, rule_id: d?.rule?.ruleId ?? null, rule_version: d?.rule?.version ?? null, outcome: 'simulated', action: d?.action ?? null, reason: { reason: d?.reason, synthetic: true, includeDrafts: input.includeDrafts, placement: input.placement ?? null, evaluated: d?.evaluated } }))
  return d ? { ...d, correlationId, placement: input.placement ?? null } : null
}

export async function ruleAction(a: Actor, ruleId: string, input: { action: 'save_draft' | 'publish' | 'disable' | 'enable' | 'rollback'; priority?: number; label?: string }) {
  requireAdmin(a)
  const p = await payload()
  const found = await p.find({ collection: 'personalization-rules', where: { ruleId: { equals: ruleId } }, draft: true, overrideAccess: false, user: adminUser(a), limit: 1 })
  const doc: any = found.docs[0]
  if (!doc) throw new HttpError(404, 'Rule not found.')
  const base = { collection: 'personalization-rules' as const, id: doc.id, overrideAccess: false, user: adminUser(a) }
  switch (input.action) {
    case 'save_draft': {
      const data: Record<string, unknown> = { _status: 'draft' }
      if (input.priority !== undefined) data.priority = input.priority
      if (input.label !== undefined) data.action = { ...doc.action, label: input.label }
      return p.update({ ...base, data: data as never, draft: true })
    }
    case 'publish': return p.update({ ...base, data: { _status: 'published' } as never })
    case 'disable': return p.update({ ...base, data: { lifecycle: 'disabled', _status: 'published' } as never })
    case 'enable': return p.update({ ...base, data: { lifecycle: 'active', _status: 'published' } as never })
    case 'rollback': {
      // Restore the previous PUBLISHED content as a NEW published version (version numbers only move forward).
      const versions = await p.findVersions({ collection: 'personalization-rules', where: { and: [{ parent: { equals: doc.id } }, { 'version._status': { equals: 'published' } }] }, sort: '-updatedAt', limit: 10, overrideAccess: false, user: adminUser(a) })
      const current = doc.ruleVersion
      const prev: any = versions.docs.map((v: any) => v.version).find((v: any) => v.ruleVersion < current)
      if (!prev) throw new HttpError(409, 'There is no earlier published version to restore.')
      const { id: _i, createdAt: _c, updatedAt: _u, ruleVersion: _rv, _status: _s, ...fields } = prev
      return p.update({ ...base, data: { ...fields, rolledBackFrom: current, _status: 'published' } as never })
    }
  }
}
