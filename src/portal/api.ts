/**
 * Route-handler wrapper for every mutation (ADR-0002 in docs/adr). Route Handlers get no framework CSRF check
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
import { HttpError } from './services'
import type { Actor } from './types'

type Opts = { public?: boolean; limit?: { max: number; windowMs: number } }
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get('origin')
  return !!o && o !== 'null' && o === origin()
}
export function handler<T, P = Record<string, string>>(schema: V<T>, fn: (a: Actor | null, body: T, params: P) => Promise<unknown>, opts: Opts = {}) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
    if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) return NextResponse.json({ error: 'JSON body required.' }, { status: 415 })
    const lim = opts.limit ?? { max: 120, windowMs: 60_000 }
    const principal = (await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value))?.sub ?? null
    if (rateLimited(`${new URL(req.url).pathname.split('/').slice(0, 3).join('/')}:${clientKey(req.headers, principal)}`, lim.max, lim.windowMs)) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
    const actor = await getActor()
    if (!actor && !opts.public) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 })
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return NextResponse.json({ error: 'Request too large.' }, { status: 413 })
    let raw: unknown
    try { const text = await req.text(); if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Request too large.' }, { status: 413 }); raw = JSON.parse(text) } catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }) }
    const parsed = safeParse(schema, raw)
    if (!parsed.success) return NextResponse.json({ error: 'The request was not valid.', field: parsed.issue.split(':')[0] }, { status: 422 })
    try {
      return NextResponse.json((await fn(actor, parsed.data, await ctx.params)) ?? { ok: true })
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, detail: e.detail ?? null }, { status: e.status })
      const pgCode = (e as { code?: string }).code
      if (pgCode === 'P0001' || pgCode === '42501') return NextResponse.json({ error: 'This change is not allowed.' }, { status: 403 }) // trigger or RLS refusal
      console.error('[portal-api]', scrubText(String((e as Error).message ?? e)))
      return NextResponse.json({ error: 'Something went wrong. Your last saved answer is safe.' }, { status: 500 })
    }
  }
}
