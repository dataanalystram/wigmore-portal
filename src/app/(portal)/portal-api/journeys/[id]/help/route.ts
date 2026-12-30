import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { requestHelp } from '@/portal/engagement'
/** Customer asks for help on a journey: one event, one decision, delivery per eligible channel (docs/WORKFLOW.md H12). */
export const POST = handler(v.object({ note: v.optional(v.string({ max: 300 })) }), (a, b, p: { id: string }) => requestHelp(a!, p.id, b), { limit: { max: 120, windowMs: 60_000 } })
