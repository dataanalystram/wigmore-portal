import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { recordOutcome } from '@/portal/services'
export const POST = handler(v.object({ actual: v.number({ min: 0, max: 1_000_000 }), evidence: v.string({ min: 3, max: 200 }) }), (a, b, p: { id: string }) => recordOutcome(a!, p.id, b))
