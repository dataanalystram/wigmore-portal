import { z } from 'zod'
import { handler } from '@/portal/api'
import { sweepReminders } from '@/portal/services'
export const POST = handler(z.object({}).strict(), (a) => sweepReminders(a!), { limit: { max: 10, windowMs: 60_000 } })
