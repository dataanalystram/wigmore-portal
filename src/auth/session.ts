import { createHash } from 'node:crypto'
import { EncryptJWT, jwtDecrypt, type JWTPayload } from 'jose'
/**
 * Portal session cookie: A256GCM-sealed (same construction as the website's Wigmore ID session), httpOnly,
 * SameSite=Lax, Secure on https origins, 8 h absolute lifetime. Holds the identity subject, the server-side session id
 * (`sid`, portal.sessions, db/portal/008) and, for Keycloak, the refresh token (never the access token). Roles and
 * organisation access are re-resolved on every request THROUGH that session, so sign-out revokes a copied cookie.
 */
/** On an https origin the cookie carries the __Host- prefix (Secure, Path=/, no Domain enforced by the browser). */
export const sessionCookieName = (o = (process.env.PORTAL_ORIGIN ?? 'http://localhost:3000')) => (o.startsWith('https://') ? '__Host-wp_session' : 'wp_session')
export const SESSION_COOKIE = sessionCookieName()
export const SESSION_MAX_S = 8 * 3600
export type SessionClaims = { sub: string; sid: string; src: 'dev' | 'keycloak'; roles?: string[]; rt?: string; idt?: string; next?: number; started: number }

const key = () => {
  const s = process.env.PORTAL_SESSION_KEY
  if (!s || s.length < 32) throw new Error('PORTAL_SESSION_KEY missing or shorter than 32 characters')
  return createHash('sha256').update(`wigmore-portal-session:v1:${s}`).digest()
}
export const seal = (claims: JWTPayload, ttlS: number) =>
  new EncryptJWT(claims).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setExpirationTime(`${ttlS}s`).encrypt(key())
export const unseal = async <T>(token: string | undefined): Promise<(T & JWTPayload) | null> => {
  if (!token) return null
  try { return (await jwtDecrypt(token, key())).payload as T & JWTPayload } catch { return null }
}
export const origin = () => (process.env.PORTAL_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, '')
export const cookieOptions = (maxAge: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: origin().startsWith('https://'), path: '/', maxAge })
export async function readSessionToken(token: string | undefined): Promise<SessionClaims | null> {
  const s = await unseal<SessionClaims>(token)
  if (!s) return null
  if (Math.floor(Date.now() / 1000) - s.started > SESSION_MAX_S) return null
  if (typeof s.sid !== 'string' || !s.sid) return null // M12: a cookie without a server-side session is not a session
  return s
}
