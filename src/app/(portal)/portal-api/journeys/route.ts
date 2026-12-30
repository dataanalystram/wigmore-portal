import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { startJourney } from '@/portal/services'
export const POST = handler(v.object({ objectiveKey: v.string({ max: 80 }), orgId: v.optional(v.uuid()), text: v.optional(v.nullable(v.string({ max: 500 }))) }), (a, b) => startJourney(a!, b))
