import { NextResponse, type NextRequest } from 'next/server'
import { FLOW_COOKIE, kc, startLogin } from '@/auth/keycloak'
import { cookieOptions } from '@/auth/session'
import { clientKey, rateLimited } from '@/lib/publicRateLimit'
export async function GET(req: NextRequest) {
  if (!kc.enabled()) return new NextResponse('Keycloak sign-in is not configured', { status: 404 })
  // Security pass: sign-in starts are rate limited like the dev sign-in (each start mints a PKCE flow cookie).
  if (rateLimited(`kc-start:${clientKey(req.headers)}`, 30, 60_000)) return new NextResponse('Too many sign-in attempts. Try again shortly.', { status: 429 })
  const { url, flow } = await startLogin()
  const res = NextResponse.redirect(url)
  res.cookies.set(FLOW_COOKIE, flow, cookieOptions(600))
  return res
}
