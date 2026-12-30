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
export const clientKey = (headers: Headers) => {
  const ip = headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'
  return crypto.createHash('sha256').update(`${process.env.PAYLOAD_SECRET ?? ''}|${ip}`).digest('hex').slice(0, 24)
}
export const __resetRateLimits = () => hits.clear()
