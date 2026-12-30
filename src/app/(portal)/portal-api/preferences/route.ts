import { z } from 'zod'
import { handler } from '@/portal/api'
import { setPreferences } from '@/portal/services'
export const POST = handler(z.object({ serviceEmail: z.boolean() }).strict(), (a, b) => setPreferences(a!, b))
