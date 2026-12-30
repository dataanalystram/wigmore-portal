import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { dismissNotice } from '@/portal/engagement'
/** Dismiss an in-app notice delivered to the actor (status read; a dismissal event is recorded). */
export const POST = handler(v.object({}), (a, _b, p: { id: string }) => dismissNotice(a!, p.id))
