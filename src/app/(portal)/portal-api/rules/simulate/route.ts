import { z } from 'zod'
import { handler } from '@/portal/api'
import { simulate } from '@/portal/rulesAdmin'
import { TRIGGERS } from '@/engine/decision'
const ans = z.record(z.string().max(60), z.object({ state: z.enum(['answered', 'unknown', 'not_applicable']), value: z.unknown() }).strict())
export const POST = handler(z.object({ trigger: z.enum(TRIGGERS), ctx: z.record(z.string().max(40), z.unknown()), answers: ans, includeDrafts: z.boolean() }).strict(), (a, b) => simulate(a!, b as never))
