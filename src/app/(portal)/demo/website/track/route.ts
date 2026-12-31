import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { origin } from '@/auth/session'
import { CONSENT_COOKIE, CONSENT_MAX_AGE_S, decodeConsent, performanceGranted, TRACK_TOKEN } from '@/lib/consent'
import { DEMO_AID_COOKIE, DEMO_EVENTS, demoEnabled, forget, remember } from '@/lib/demoWebsite'
import { clientKey, rateLimited } from '@/lib/publicRateLimit'

const MAX_BODY = 2048
/**
 * Local demo of the website's POST /track (M11 item 6), same contract: {event, assetKey, path}, collected only with
 * current performance consent; without it 204, nothing collected, and the anonymous id cookie and what it held are
 * deleted. Never reads the portal session and never writes to the database (src/lib/demoWebsite.ts).
 */
export async function POST(req: NextRequest) {
  if (!demoEnabled()) return new NextResponse(null, { status: 404 })
  const o = req.headers.get('origin')
  if (!o || o !== origin()) return NextResponse.json({ ok: false }, { status: 403 })
  const consent = req.cookies.get(CONSENT_COOKIE)?.value
  const old = req.cookies.get(DEMO_AID_COOKIE)?.value
  const secure = req.nextUrl.protocol === 'https:'
  if (!performanceGranted(consent)) {
    const res = new NextResponse(null, { status: 204 })
    if (old) { forget(old); res.cookies.set(DEMO_AID_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, maxAge: 0, path: '/' }) }
    return res
  }
  if (rateLimited(`demo-track:${clientKey(req.headers)}`, 120, 10 * 60 * 1000)) return new NextResponse(null, { status: 429 })
  const text = await req.text()
  if (text.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 })
  let body: { event?: unknown; assetKey?: unknown; path?: unknown } = {}
  try { body = JSON.parse(text) } catch { return NextResponse.json({ ok: false }, { status: 400 }) }
  const ev = typeof body.event === 'string' && (DEMO_EVENTS as readonly string[]).includes(body.event) ? body.event : null
  const key = typeof body.assetKey === 'string' && TRACK_TOKEN.test(body.assetKey) ? body.assetKey : null
  if (!ev || !key) return NextResponse.json({ ok: false }, { status: 400 })
  const aid = old && /^[0-9a-f-]{36}$/i.test(old) ? old : randomUUID()
  remember(aid, key)
  const res = NextResponse.json({ ok: true })
  // The id never outlives the consent it depends on (as on the site).
  const at = Date.parse(decodeConsent(consent)?.at ?? '') || Date.now()
  const left = Math.max(60, Math.min(CONSENT_MAX_AGE_S, Math.floor((at + CONSENT_MAX_AGE_S * 1000 - Date.now()) / 1000)))
  res.cookies.set(DEMO_AID_COOKIE, aid, { httpOnly: true, sameSite: 'lax', secure, maxAge: left, path: '/' })
  return res
}
