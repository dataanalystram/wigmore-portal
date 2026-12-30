import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { completeDiscovery } from '@/portal/services'
export const POST = handler(v.object({}), (a, _b, p: { id: string }) => completeDiscovery(a!, p.id))
