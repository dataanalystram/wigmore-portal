import { NextResponse, type NextRequest } from 'next/server'
import { cookieOptions, SESSION_COOKIE } from '@/auth/session'
import { sameOrigin } from '@/portal/api'
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0))
  return res
}
