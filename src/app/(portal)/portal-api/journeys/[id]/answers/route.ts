import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { submitAnswer } from '@/portal/services'
const value = v.union([v.string({ max: 1000 }), v.number(), v.array(v.string({ max: 80 }), { max: 20 }), v.literalNull()])
export const POST = handler(v.object({ qid: v.string({ max: 60 }), state: v.enum(['answered', 'unknown', 'not_applicable'] as const), value: v.optional(value) }), (a, b, p: { id: string }) => submitAnswer(a!, p.id, b), { limit: { max: 240, windowMs: 60_000 } })
