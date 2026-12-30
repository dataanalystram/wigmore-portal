import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { simulate } from '@/portal/rulesAdmin'
import { TRIGGERS } from '@/engine/decision'
const ans = v.record(v.object({ state: v.enum(['answered', 'unknown', 'not_applicable'] as const), value: v.unknown() }), { maxKeys: 60, keyMax: 60 })
export const POST = handler(v.object({ trigger: v.enum(TRIGGERS), ctx: v.record(v.unknown(), { maxKeys: 20, keyMax: 40 }), answers: ans, includeDrafts: v.boolean() }), (a, b) => simulate(a!, b as never))
