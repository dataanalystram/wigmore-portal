/**
 * Route-handler wrapper for every mutation (ADR-0002 in docs/adr). The signed-in actor is resolved through the live
 * server-side session named in the cookie (M12, db/portal/008): a revoked session answers 401 like a signed-out request. Route Handlers get no framework CSRF check
 * (unlike Server Actions; see docs/adr/0002), so each POST requires: Origin equal to PORTAL_ORIGIN,
 * content-type application/json, a signed-in actor (unless public), a strict body schema (src/lib/validate.ts; mass-assignment guard), a 16 KB body cap,
 * and a per-instance rate limit. Errors never echo input; unexpected errors are logged without parameters.
 */
import { NextResponse, type NextRequest } from 'next/server'
import { MAX_BODY_BYTES, safeParse, type V } from '../lib/validate'
import { getActor } from '../auth/actor'
import { origin, readSessionToken, SESSION_COOKIE } from '../auth/session'
import { clientKey, rateLimited } from '../lib/publicRateLimit'
import { scrubText } from '../lib/logRedact'
import { securityEvent } from '../lib/securityLog'
import { HttpError } from './services'
import type { Actor } from './types'

type Opts = { public?: boolean; limit?: { max: number; windowMs: number } }
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get('origin')
  return !!o && o !== 'null' && o === origin()
}
/**
 * Security log line for a request refused before it reached a service (security pass, docs/SECURITY.md §6): the route
 * with ids replaced, the status and reason, and the salted client-key hash. No body, no cookie, no address, no names.
 * Refusals inside a service (403/404 on a resource) are written to portal.audit_events instead (repo.audit).
 */
export function refused(req: Request, status: number, reason: string, key?: string) {
  const route = new URL(req.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').slice(0, 120)
  securityEvent('portal.refused', { status, reason, route, client: key ?? null })
}
export function handler<T, P = Record<string, string>>(schema: V<T>, fn: (a: Actor | null, body: T, params: P) => Promise<unknown>, opts: Opts = {}) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    const no = (status: number, reason: string, body: Record<string, unknown>, key?: string) => { refused(req, status, reason, key); return NextResponse.json(body, { status }) }
    if (!sameOrigin(req)) return no(403, 'origin', { error: 'Cross-origin request refused.' })
    if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) return no(415, 'content-type', { error: 'JSON body required.' })
    const lim = opts.limit ?? { max: 120, windowMs: 60_000 }
    const principal = (await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value))?.sub ?? null
    const key = clientKey(req.headers, principal)
    if (rateLimited(`${new URL(req.url).pathname.split('/').slice(0, 3).join('/')}:${key}`, lim.max, lim.windowMs)) return no(429, 'rate-limit', { error: 'Too many requests. Try again shortly.' }, key)
    const actor = await getActor()
    if (!actor && !opts.public) return no(401, 'signed-out', { error: 'Sign in to continue.' }, key)
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return no(413, 'too-large', { error: 'Request too large.' }, key)
    let raw: unknown
    try { const text = await req.text(); if (text.length > MAX_BODY_BYTES) return no(413, 'too-large', { error: 'Request too large.' }, key); raw = JSON.parse(text) } catch { return no(400, 'bad-json', { error: 'Invalid JSON.' }, key) }
    const parsed = safeParse(schema, raw)
    if (!parsed.success) return no(422, 'schema', { error: 'The request was not valid.', field: parsed.issue.split(':')[0] }, key)
    try {
      return NextResponse.json((await fn(actor, parsed.data, await ctx.params)) ?? { ok: true })
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, detail: e.detail ?? null }, { status: e.status })
      const pgCode = (e as { code?: string }).code
      if (pgCode === 'P0001' || pgCode === '42501') return NextResponse.json({ error: 'This change is not allowed.' }, { status: 403 }) // trigger or RLS refusal
      // M12 (F14, F16): a unique index refused a write that raced another request: a conflict, never a 500.
      if (pgCode === '23505') return NextResponse.json({ error: 'This was changed at the same time by another request. Reload and try again.' }, { status: 409 })
      console.error('[portal-api]', scrubText(String((e as Error).message ?? e)))
      return NextResponse.json({ error: 'Something went wrong. Your last saved answer is safe.' }, { status: 500 })
    }
  }
}
