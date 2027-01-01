import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { moveAction } from '@/portal/actions'
/** The assignee moves an assigned action (M11 item 4): respond, request a correction, or complete. */
export const POST = handler(v.object({ move: v.enum(['respond', 'request_correction', 'complete'] as const), note: v.optional(v.string({ max: 1000 })) }), (a, b, p: { id: string }) => moveAction(a!, p.id, b))
