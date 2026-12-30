import { z } from 'zod'
import { handler } from '@/portal/api'
import { updateMilestone } from '@/portal/services'
export const POST = handler(z.object({ status: z.enum(['planned', 'in_progress', 'done', 'delayed']) }).strict(), (a, b, p: { id: string }) => updateMilestone(a!, p.id, b.status))
