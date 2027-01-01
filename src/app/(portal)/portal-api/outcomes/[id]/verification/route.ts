import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { outcomeAction } from '@/portal/services'
/** Outcome verification steps (M11 item 2): submit evidence, request verification, verify, return (reason required). */
export const POST = handler(v.object({ action: v.enum(['submit_evidence', 'request_verification', 'verify', 'return'] as const), reference: v.optional(v.string({ max: 200 })), reason: v.optional(v.string({ max: 1000 })),
  // M12 F13: verify and return name the version the reviewer saw (required for those two; a stale one answers 409).
  version: v.optional(v.number({ min: 1, max: 100000, int: true })) }),
  (a, b, p: { id: string }) => outcomeAction(a!, p.id, b))
