import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { simulate } from '@/portal/rulesAdmin'
import { PLACEMENTS, TRIGGERS } from '@/engine/decision'
const ans = v.record(v.object({ state: v.enum(['answered', 'unknown', 'not_applicable'] as const), value: v.unknown() }), { maxKeys: 60, keyMax: 60 })
export const POST = handler(v.object({ trigger: v.enum(TRIGGERS), ctx: v.record(v.unknown(), { maxKeys: 20, keyMax: 40 }), answers: ans, includeDrafts: v.boolean(), placement: v.optional(v.enum(PLACEMENTS)),
  exposure: v.optional(v.record(v.object({ selectedAt: v.array(v.string({ max: 40 }), { max: 50 }), impressions: v.number({ min: 0, max: 100000, int: true }), dismissed: v.boolean() }), { maxKeys: 40, keyMax: 80 })) }), (a, b) => simulate(a!, b as never))
