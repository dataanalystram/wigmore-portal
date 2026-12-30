import crypto from 'node:crypto'
/**
 * Copied from the website (src/lib/publicRateLimit.ts): best-effort per-instance limiter. The client address is never
 * stored, only a salted hash. A global limit belongs at the edge (Requires Mark).
 */
const hits = new Map<string, number[]>()
export function rateLimited(key: string, max = 5, windowMs = 10 * 60 * 1000, now = Date.now()): boolean {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  list.push(now)
  hits.set(key, list)
  if (hits.size > 5000) hits.clear()
  return list.length > max
}

/**
 * Forwarding headers (x-real-ip, x-forwarded-for) are client-controlled unless a proxy we run overwrites them, so they
 * are trusted only when PORTAL_TRUSTED_PROXY=enabled says the app sits behind such a proxy. Default: off.
 */
export const trustedProxy = () => process.env.PORTAL_TRUSTED_PROXY === 'enabled'

/**
 * Rate-limit key, in order of preference:
 *  1. the signed-in session principal (verified session subject), so one account cannot rotate headers to escape;
 *  2. behind a configured trusted proxy only: x-real-ip, else the LAST x-forwarded-for hop (the one our proxy appended);
 *  3. otherwise one shared bucket for unauthenticated direct traffic. Next.js route handlers do not expose the socket
 *     address, and Next itself fills x-forwarded-for only when the client did not, so no header can be trusted here.
 *     Sharing a bucket fails closed (stricter), never open.
 */
export function clientKey(headers: Headers, principal?: string | null, trusted: boolean = trustedProxy()): string {
  let id: string
  if (principal) id = `principal:${principal}`
  else if (trusted) {
    const xff = (headers.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    id = `ip:${headers.get('x-real-ip')?.trim() || xff[xff.length - 1] || 'unknown'}`
  } else id = 'direct:untrusted'
  return crypto.createHash('sha256').update(`${process.env.PAYLOAD_SECRET ?? ''}|${id}`).digest('hex').slice(0, 24)
}
export const __resetRateLimits = () => hits.clear()
