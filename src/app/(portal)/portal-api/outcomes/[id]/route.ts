import { z } from 'zod'
import { handler } from '@/portal/api'
import { recordOutcome } from '@/portal/services'
export const POST = handler(z.object({ actual: z.number().finite().min(0).max(1_000_000), evidence: z.string().min(3).max(200) }).strict(), (a, b, p: { id: string }) => recordOutcome(a!, p.id, b))
