import { NextResponse, type NextRequest } from 'next/server'
import { devPersonasEnabled, PERSONAS } from '@/auth/devPersonas'
import { cookieOptions, origin, readSessionToken, seal, SESSION_COOKIE, SESSION_MAX_S } from '@/auth/session'
import { sameOrigin } from '@/portal/api'
import { clientKey, rateLimited } from '@/lib/publicRateLimit'
import { securityEvent, subjectHash } from '@/lib/securityLog'
import { openSession } from '@/db/withActor'
/** DEVELOPMENT ONLY. 404 unless the build was made with PORTAL_DEV_PERSONAS=enabled (inlined at build time). */
export async function POST(req: NextRequest) {
  if (!devPersonasEnabled()) return new NextResponse('Not found', { status: 404 })
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
  const principal = (await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value))?.sub ?? null
  if (rateLimited(`dev-signin:${clientKey(req.headers, principal)}`, 60, 60_000)) return NextResponse.json({ error: 'Too many sign-ins.' }, { status: 429 })
  const isForm = (req.headers.get('content-type') ?? '').startsWith('application/x-www-form-urlencoded')
  let persona: string | undefined
  let next = '/workspace'
  if (isForm) {
    const fd = await req.formData().catch(() => null)
    persona = String(fd?.get('persona') ?? '')
    const n = String(fd?.get('next') ?? '')
    if (/^\/(?!\/)[\w\-/]*$/.test(n)) next = n
  } else {
    persona = ((await req.json().catch(() => ({}))) as { persona?: string }).persona
  }
  const p = PERSONAS.find((x) => x.key === persona)
  if (!p) return isForm ? NextResponse.redirect(new URL('/sign-in?error=persona', origin()), 303) : NextResponse.json({ error: 'Unknown persona.' }, { status: 422 })
  const dest = p.key === 'ezra' ? '/internal/rules' : p.key === 'avery' ? '/internal/approvals' : next
  // M12: every sign-in opens a server-side session (portal.sessions); without the database there is no sign-in (fail closed).
  let sid: string | null = null
  try { sid = await openSession(`dev:${p.key}`, SESSION_MAX_S) } catch {
    securityEvent('portal.auth', { outcome: 'failure', reason: 'session-store', src: 'dev' })
    return isForm ? NextResponse.redirect(new URL('/sign-in?error=signin', origin()), 303) : NextResponse.json({ error: 'Sign-in is unavailable right now.' }, { status: 503 })
  }
  if (!sid) return isForm ? NextResponse.redirect(new URL('/sign-in?error=persona', origin()), 303) : NextResponse.json({ error: 'Unknown persona.' }, { status: 422 })
  const res = isForm ? NextResponse.redirect(new URL(dest, origin()), 303) : NextResponse.json({ ok: true })
  securityEvent('portal.auth', { outcome: 'success', src: 'dev', subject: subjectHash(`dev:${p.key}`) })
  res.cookies.set(SESSION_COOKIE, await seal({ sub: `dev:${p.key}`, sid, src: 'dev', started: Math.floor(Date.now() / 1000) }, SESSION_MAX_S), cookieOptions(SESSION_MAX_S))
  return res
}
