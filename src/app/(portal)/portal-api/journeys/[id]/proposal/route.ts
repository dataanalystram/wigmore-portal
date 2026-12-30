import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { createDraftProposal } from '@/portal/services'
export const POST = handler(v.object({}), (a, _b, p: { id: string }) => createDraftProposal(a!, p.id))
