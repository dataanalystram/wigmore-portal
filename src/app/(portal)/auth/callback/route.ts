import { NextResponse, type NextRequest } from 'next/server'
import { finishLogin, FLOW_COOKIE, kc } from '@/auth/keycloak'
import { cookieOptions, origin, seal, SESSION_COOKIE, SESSION_MAX_S } from '@/auth/session'
import { clientKey, rateLimited } from '@/lib/publicRateLimit'
import { openSession } from '@/db/withActor'
import { authFailureReason, securityEvent, subjectHash } from '@/lib/securityLog'
export async function GET(req: NextRequest) {
  if (!kc.enabled()) return new NextResponse('Not found', { status: 404 })
  // Security pass: code-exchange attempts are rate limited (each one is a token request to the identity provider).
  const client = clientKey(req.headers)
  if (rateLimited(`kc-callback:${client}`, 30, 60_000)) { securityEvent('portal.auth', { outcome: 'refused', reason: 'rate-limit', src: 'keycloak', client }); return NextResponse.redirect(`${origin()}/sign-in?error=signin`) }
  try {
    const claims = await finishLogin(req.nextUrl.searchParams, req.cookies.get(FLOW_COOKIE)?.value)
    // M12: a server-side session row (portal.sessions); an identity with no provisioned principal gets none.
    const sid = await openSession(claims.sub, SESSION_MAX_S)
    if (!sid) throw new Error('principal not provisioned')
    const s = { ...claims, sid }
    const res = NextResponse.redirect(`${origin()}/workspace`)
    res.cookies.set(SESSION_COOKIE, await seal(s as never, SESSION_MAX_S), cookieOptions(SESSION_MAX_S))
    res.cookies.set(FLOW_COOKIE, '', cookieOptions(0))
    securityEvent('portal.auth', { outcome: 'success', src: 'keycloak', subject: subjectHash(s.sub), roles: (s.roles ?? []).join(','), client })
    return res
  } catch (e) {
    securityEvent('portal.auth', { outcome: 'failure', reason: authFailureReason(e), src: 'keycloak', client })
    return NextResponse.redirect(`${origin()}/sign-in?error=signin`)
  }
}
