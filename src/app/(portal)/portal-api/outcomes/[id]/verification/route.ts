import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { outcomeAction } from '@/portal/services'
/** Outcome verification steps (M11 item 2): submit evidence, request verification, verify, return (reason required). */
export const POST = handler(v.object({ action: v.enum(['submit_evidence', 'request_verification', 'verify', 'return'] as const), reference: v.optional(v.string({ max: 200 })), reason: v.optional(v.string({ max: 1000 })) }),
  (a, b, p: { id: string }) => outcomeAction(a!, p.id, b))
