import { z } from 'zod'
import { handler } from '@/portal/api'
import { createDraftProposal } from '@/portal/services'
export const POST = handler(z.object({}).strict(), (a, _b, p: { id: string }) => createDraftProposal(a!, p.id))
