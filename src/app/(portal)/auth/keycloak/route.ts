import { NextResponse } from 'next/server'
import { FLOW_COOKIE, kc, startLogin } from '@/auth/keycloak'
import { cookieOptions } from '@/auth/session'
export async function GET() {
  if (!kc.enabled()) return new NextResponse('Keycloak sign-in is not configured', { status: 404 })
  const { url, flow } = await startLogin()
  const res = NextResponse.redirect(url)
  res.cookies.set(FLOW_COOKIE, flow, cookieOptions(600))
  return res
}
