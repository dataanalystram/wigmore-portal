import { z } from 'zod'
import { handler } from '@/portal/api'
import { ruleAction } from '@/portal/rulesAdmin'
export const POST = handler(z.object({ action: z.enum(['save_draft', 'publish', 'disable', 'enable', 'rollback']), priority: z.number().int().min(0).max(1000).optional(), label: z.string().min(2).max(120).optional() }).strict(), async (a, b, p: { ruleId: string }) => { await ruleAction(a!, p.ruleId, b); return { ok: true } }, { limit: { max: 30, windowMs: 60_000 } })
