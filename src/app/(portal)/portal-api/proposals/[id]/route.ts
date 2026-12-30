import { z } from 'zod'
import { handler } from '@/portal/api'
import { proposalAction } from '@/portal/services'
const lines = z.array(z.string().min(1).max(300)).max(20)
export const POST = handler(z.object({ action: z.enum(['submit', 'approve', 'request_changes', 'accept', 'withdraw', 'revise']), fingerprint: z.string().regex(/^[0-9a-f]{64}$/).optional(), comment: z.string().max(1000).optional(), assumptions: lines.optional(), exclusions: lines.optional() }).strict(), (a, b, p: { id: string }) => proposalAction(a!, p.id, b), { limit: { max: 30, windowMs: 60_000 } })
