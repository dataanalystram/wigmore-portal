import { NextResponse, type NextRequest } from 'next/server'
import { finishLogin, FLOW_COOKIE, kc } from '@/auth/keycloak'
import { cookieOptions, origin, seal, SESSION_COOKIE, SESSION_MAX_S } from '@/auth/session'
export async function GET(req: NextRequest) {
  if (!kc.enabled()) return new NextResponse('Not found', { status: 404 })
  try {
    const s = await finishLogin(req.nextUrl.searchParams, req.cookies.get(FLOW_COOKIE)?.value)
    const res = NextResponse.redirect(`${origin()}/workspace`)
    res.cookies.set(SESSION_COOKIE, await seal(s as never, SESSION_MAX_S), cookieOptions(SESSION_MAX_S))
    res.cookies.set(FLOW_COOKIE, '', cookieOptions(0))
    return res
  } catch { return NextResponse.redirect(`${origin()}/sign-in?error=signin`) }
}
