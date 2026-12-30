import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { updateMilestone } from '@/portal/services'
export const POST = handler(v.object({ status: v.enum(['planned', 'in_progress', 'done', 'delayed'] as const) }), (a, b, p: { id: string }) => updateMilestone(a!, p.id, b.status))
