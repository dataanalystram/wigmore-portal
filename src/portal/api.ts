/**
 * Route-handler wrapper for every mutation (ADR-0002 in docs/adr). Route Handlers get no framework CSRF check
 * (unlike Server Actions; see docs/adr/0002), so each POST requires: Origin equal to PORTAL_ORIGIN,
 * content-type application/json, a signed-in actor (unless public), a strict zod body (mass-assignment guard),
 * and a per-instance rate limit. Errors never echo input; unexpected errors are logged without parameters.
 */
import { NextResponse, type NextRequest } from 'next/server'
import type { z } from 'zod'
import { getActor } from '../auth/actor'
import { origin } from '../auth/session'
import { clientKey, rateLimited } from '../lib/publicRateLimit'
import { scrubText } from '../lib/logRedact'
import { HttpError } from './services'
import type { Actor } from './types'

type Opts = { public?: boolean; limit?: { max: number; windowMs: number } }
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get('origin')
  return !!o && o !== 'null' && o === origin()
}
export function handler<S extends z.ZodTypeAny, P = Record<string, string>>(schema: S, fn: (a: Actor | null, body: z.infer<S>, params: P) => Promise<unknown>, opts: Opts = {}) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
    if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) return NextResponse.json({ error: 'JSON body required.' }, { status: 415 })
    const lim = opts.limit ?? { max: 120, windowMs: 60_000 }
    if (rateLimited(`${new URL(req.url).pathname.split('/').slice(0, 3).join('/')}:${clientKey(req.headers)}`, lim.max, lim.windowMs)) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
    const actor = await getActor()
    if (!actor && !opts.public) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 })
    let raw: unknown
    try { raw = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }) }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return NextResponse.json({ error: 'The request was not valid.', fields: parsed.error.issues.map((i) => i.path.join('.')) }, { status: 422 })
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
