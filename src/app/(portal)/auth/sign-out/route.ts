import { NextResponse, type NextRequest } from 'next/server'
import { cookieOptions, readSessionToken, SESSION_COOKIE } from '@/auth/session'
import { revokeSession } from '@/db/withActor'
import { securityEvent, subjectHash } from '@/lib/securityLog'
import { safeParse, v } from '@/lib/validate'
import { sameOrigin } from '@/portal/api'

const Body = v.object({ everywhere: v.optional(v.boolean()) })
/**
 * Sign out (M12: server-side). Revokes this session in portal.sessions, so a copy of the cookie is refused from now on;
 * with {"everywhere": true}, every live session of the same person (other browsers and devices). The cookie is always
 * cleared. If the session store cannot be reached the answer is 503 (the cookie is still cleared) so the person knows
 * the other copies were NOT revoked.
 */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request refused.' }, { status: 403 })
  const text = (await req.text().catch(() => '')).slice(0, 1024)
  let raw: unknown = {}
  try { raw = text ? JSON.parse(text) : {} } catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }) }
  const parsed = safeParse(Body, raw)
  if (!parsed.success) return NextResponse.json({ error: 'The request was not valid.' }, { status: 422 })
  const everywhere = parsed.data.everywhere === true
  const s = await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value)
  let revoked = 0, failed = false
  if (s) { try { revoked = await revokeSession(s.sub, s.sid, everywhere) } catch { failed = true } }
  securityEvent('portal.auth', { outcome: failed ? 'sign-out-store-error' : everywhere ? 'sign-out-everywhere' : 'sign-out', subject: subjectHash(s?.sub), revoked })
  const res = failed ? NextResponse.json({ error: 'You are signed out here, but other sessions could not be ended. Try again.' }, { status: 503 }) : NextResponse.json({ ok: true, revoked })
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0))
  return res
}
