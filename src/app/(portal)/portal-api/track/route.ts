import { cookies } from 'next/headers'
import { CONSENT_COOKIE } from '@/lib/consent'
import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { trackEvent } from '@/portal/engagement'
/**
 * First-party behavioural events with the website's /track schema ({event, assetKey, path}). Collected only with
 * performance-cookie consent for the current policy; otherwise answered with collected:false and nothing stored.
 */
export const POST = handler(v.object({ event: v.string({ min: 1, max: 80 }), assetKey: v.string({ min: 1, max: 80 }), path: v.optional(v.string({ max: 2048 })) }),
  async (a, b) => trackEvent(a!, (await cookies()).get(CONSENT_COOKIE)?.value, b), { limit: { max: 120, windowMs: 10 * 60_000 } })
