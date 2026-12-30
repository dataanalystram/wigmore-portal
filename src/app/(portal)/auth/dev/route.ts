import { NextResponse, type NextRequest } from 'next/server'
import { devPersonasEnabled, PERSONAS } from '@/auth/devPersonas'
import { cookieOptions, seal, SESSION_COOKIE, SESSION_MAX_S } from '@/auth/session'
import { sameOrigin } from '@/portal/api'
import { clientKey, rateLimited } from '@/lib/publicRateLimit'
/** DEVELOPMENT ONLY. 404 unless the build was made with PORTAL_DEV_PERSONAS=enabled (inlined at build time). */
export async function POST(req: NextRequest) {
  if (!devPersonasEnabled()) return new NextResponse('Not found', { status: 404 })
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
  if (rateLimited(`dev-signin:${clientKey(req.headers)}`, 60, 60_000)) return NextResponse.json({ error: 'Too many sign-ins.' }, { status: 429 })
  const body = (await req.json().catch(() => ({}))) as { persona?: string }
  const p = PERSONAS.find((x) => x.key === body.persona)
  if (!p) return NextResponse.json({ error: 'Unknown persona.' }, { status: 422 })
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, await seal({ sub: `dev:${p.key}`, src: 'dev', started: Math.floor(Date.now() / 1000) }, SESSION_MAX_S), cookieOptions(SESSION_MAX_S))
  return res
}
