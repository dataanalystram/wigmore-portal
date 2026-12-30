import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { ruleAction } from '@/portal/rulesAdmin'
export const POST = handler(v.object({ action: v.enum(['save_draft', 'publish', 'disable', 'enable', 'rollback'] as const), priority: v.optional(v.number({ int: true, min: 0, max: 1000 })), label: v.optional(v.string({ min: 2, max: 120 })) }), async (a, b, p: { ruleId: string }) => { await ruleAction(a!, p.ruleId, b); return { ok: true } }, { limit: { max: 30, windowMs: 60_000 } })
