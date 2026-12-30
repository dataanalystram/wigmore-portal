import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { proposalAction } from '@/portal/services'
const lines = v.array(v.string({ min: 1, max: 300 }), { max: 20 })
export const POST = handler(v.object({ action: v.enum(['submit', 'approve', 'request_changes', 'reject', 'accept', 'withdraw', 'revise'] as const), fingerprint: v.optional(v.string({ max: 64, pattern: /^[0-9a-f]{64}$/ })), comment: v.optional(v.string({ max: 1000 })), assumptions: v.optional(lines), exclusions: v.optional(lines) }), (a, b, p: { id: string }) => proposalAction(a!, p.id, b), { limit: { max: 30, windowMs: 60_000 } })
