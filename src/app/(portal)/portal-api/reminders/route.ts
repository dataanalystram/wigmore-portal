import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { sweepReminders } from '@/portal/services'
export const POST = handler(v.object({}), (a) => sweepReminders(a!), { limit: { max: 10, windowMs: 60_000 } })
