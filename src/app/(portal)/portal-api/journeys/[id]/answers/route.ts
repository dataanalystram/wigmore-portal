import { z } from 'zod'
import { handler } from '@/portal/api'
import { submitAnswer } from '@/portal/services'
const value = z.union([z.string().max(1000), z.number(), z.array(z.string().max(80)).max(20), z.null()])
export const POST = handler(z.object({ qid: z.string().max(60), state: z.enum(['answered', 'unknown', 'not_applicable']), value: value.optional() }).strict(), (a, b, p: { id: string }) => submitAnswer(a!, p.id, b), { limit: { max: 240, windowMs: 60_000 } })
