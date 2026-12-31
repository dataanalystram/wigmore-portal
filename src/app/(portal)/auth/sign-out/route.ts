import { NextResponse, type NextRequest } from 'next/server'
import { cookieOptions, readSessionToken, SESSION_COOKIE } from '@/auth/session'
import { securityEvent, subjectHash } from '@/lib/securityLog'
import { sameOrigin } from '@/portal/api'
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
  securityEvent('portal.auth', { outcome: 'sign-out', subject: subjectHash((await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value))?.sub) })
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0))
  return res
}
