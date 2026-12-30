import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { recordInteraction } from '@/portal/engagement'
/** An interaction with an in-app engagement the actor was shown (click, dismissal, completion). */
export const POST = handler(v.object({ kind: v.enum(['clicked', 'dismissed', 'completed'] as const), correlationId: v.uuid(), ruleId: v.string({ min: 1, max: 80 }) }), (a, b) => recordInteraction(a!, b), { limit: { max: 120, windowMs: 60_000 } })
