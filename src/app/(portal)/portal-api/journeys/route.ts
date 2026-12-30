import { z } from 'zod'
import { handler } from '@/portal/api'
import { startJourney } from '@/portal/services'
export const POST = handler(z.object({ objectiveKey: z.string().max(80), orgId: z.string().uuid().optional(), text: z.string().max(500).nullable().optional() }).strict(), (a, b) => startJourney(a!, b))
