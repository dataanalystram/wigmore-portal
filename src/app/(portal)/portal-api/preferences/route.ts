import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { setPreferences } from '@/portal/services'
export const POST = handler(v.object({ serviceEmail: v.boolean() }), (a, b) => setPreferences(a!, b))
