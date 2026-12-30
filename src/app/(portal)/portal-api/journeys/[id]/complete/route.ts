import { z } from 'zod'
import { handler } from '@/portal/api'
import { completeDiscovery } from '@/portal/services'
export const POST = handler(z.object({}).strict(), (a, _b, p: { id: string }) => completeDiscovery(a!, p.id))
