/**
 * Keycloak OIDC boundary for the portal: mirrors the website's src/governance/wigmoreId.ts (auth code + PKCE S256,
 * sealed flow cookie, ID token verified against JWKS/iss/aud/nonce/exp, roles from the verified access token,
 * refresh every 5 minutes, fail closed). Client `wigmore-portal`; realm roles `portal-<role>`.
 * Off unless KEYCLOAK_ISSUER and KEYCLOAK_PORTAL_CLIENT_SECRET are set. Real realm/client: Requires Mark.
 * Keycloak decides WHO you are; organisation and resource access comes from portal memberships (RLS).
 */
import { createHash, randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose'
import { seal, unseal, origin, type SessionClaims } from './session'

export const PORTAL_ROLES = ['prospect', 'customer', 'gainsight_ae', 'consultant', 'partner', 'approver', 'experience_admin'] as const
export type PortalRole = (typeof PORTAL_ROLES)[number]
export const FLOW_COOKIE = 'wp_flow'
const REFRESH_EVERY_S = 300

export const kc = {
  issuer: () => process.env.KEYCLOAK_ISSUER?.replace(/\/$/, ''),
  clientId: () => process.env.KEYCLOAK_PORTAL_CLIENT_ID ?? 'wigmore-portal',
  secret: () => process.env.KEYCLOAK_PORTAL_CLIENT_SECRET,
  enabled: () => Boolean(process.env.KEYCLOAK_ISSUER && process.env.KEYCLOAK_PORTAL_CLIENT_SECRET),
  /** Audience the ACCESS token must carry (Keycloak audience mapper on the client; real mapper: Requires Mark). */
  accessAudience: () => process.env.KEYCLOAK_PORTAL_ACCESS_AUDIENCE ?? process.env.KEYCLOAK_PORTAL_CLIENT_ID ?? 'wigmore-portal',
}
export const redirectUri = () => `${origin()}/auth/callback`

/** Map verified realm roles to portal roles. Unknown roles are dropped (least privilege). */
export const mapRoles = (realmRoles: unknown): PortalRole[] =>
  (Array.isArray(realmRoles) ? realmRoles : []).filter((r): r is string => typeof r === 'string' && r.startsWith('portal-'))
    .map((r) => r.slice(7).replace(/-/g, '_')).filter((r): r is PortalRole => (PORTAL_ROLES as readonly string[]).includes(r))

let jwks: JWTVerifyGetKey | undefined
const keys = () => (jwks ??= createRemoteJWKSet(new URL(`${kc.issuer()}/protocol/openid-connect/certs`)))
export const __setJwks = (k: JWTVerifyGetKey) => { jwks = k } // tests only

const b64u = (b: Buffer) => b.toString('base64url')
export const startLogin = async () => {
  const state = b64u(randomBytes(32)), nonce = b64u(randomBytes(32)), verifier = b64u(randomBytes(48))
  const url = new URL(`${kc.issuer()}/protocol/openid-connect/auth`)
  url.search = new URLSearchParams({ client_id: kc.clientId(), response_type: 'code', scope: 'openid email profile', redirect_uri: redirectUri(),
    state, nonce, code_challenge: b64u(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' }).toString()
  return { url: url.toString(), flow: await seal({ state, nonce, verifier }, 600) }
}

type Tokens = { id_token: string; access_token: string; refresh_token: string }
const tokenCall = async (body: Record<string, string>): Promise<Tokens> => {
  const res = await fetch(`${kc.issuer()}/protocol/openid-connect/token`, { method: 'POST', cache: 'no-store', body: new URLSearchParams(body),
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(`${encodeURIComponent(kc.clientId())}:${encodeURIComponent(kc.secret()!)}`).toString('base64') } })
  if (!res.ok) throw new Error(`token endpoint ${res.status}`)
  return res.json()
}

/**
 * Verify ID + access tokens and derive the identity. Exported for tests with a local JWKS.
 * ID token: signature, iss, aud = client, exp, nonce; when it names several audiences, azp must be this client (OIDC Core 3.1.3.7).
 * Access token (security pass, docs/SECURITY-REVIEW.md F5): signature, iss, exp, aud includes the portal audience, azp = this
 * client, typ = Bearer (so an ID token or a token minted for another client cannot stand in for it), and the same subject.
 */
export async function identityFromTokens(t: Pick<Tokens, 'id_token' | 'access_token'>, nonce?: string) {
  const opts = { issuer: kc.issuer(), clockTolerance: 30, algorithms: ['RS256', 'ES256', 'PS256'] }
  const { payload } = await jwtVerify(t.id_token, keys(), { ...opts, audience: kc.clientId() })
  if (nonce !== undefined && payload.nonce !== nonce) throw new Error('nonce mismatch')
  const idAzp = (payload as JWTPayload & { azp?: string }).azp
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && idAzp !== kc.clientId()) throw new Error('id token azp mismatch')
  if (idAzp !== undefined && idAzp !== kc.clientId()) throw new Error('id token azp mismatch')
  const { payload: at } = await jwtVerify(t.access_token, keys(), { ...opts, audience: kc.accessAudience() })
  const a = at as JWTPayload & { azp?: string; typ?: string; realm_access?: { roles?: unknown } }
  if (a.typ !== 'Bearer') throw new Error('not an access token')
  if (!at.sub || at.sub !== payload.sub || a.azp !== kc.clientId()) throw new Error('token mismatch')
  return { sub: payload.sub!, roles: mapRoles(a.realm_access?.roles) }
}

export async function finishLogin(params: URLSearchParams, flowCookie: string | undefined) {
  const flow = await unseal<{ state: string; nonce: string; verifier: string }>(flowCookie)
  if (!flow || !params.get('state') || params.get('state') !== flow.state) throw new Error('state mismatch')
  if (params.get('error')) throw new Error('sign-in refused')
  const t = await tokenCall({ grant_type: 'authorization_code', code: params.get('code') ?? '', redirect_uri: redirectUri(), code_verifier: flow.verifier })
  const id = await identityFromTokens(t, flow.nonce)
  if (!id.roles.length) throw new Error('no portal role')
  const now = Math.floor(Date.now() / 1000)
  // sid is filled in by the callback once the server-side session is opened (portal.open_session).
  const s: Omit<SessionClaims, 'sid'> = { sub: `kc:${id.sub}`, src: 'keycloak', roles: id.roles, rt: t.refresh_token, idt: t.id_token, next: now + REFRESH_EVERY_S, started: now }
  return s
}

/** Refresh when due; null = signed out (Keycloak said no or is down: fail closed). */
export async function refreshIfDue(s: SessionClaims): Promise<SessionClaims | null> {
  const now = Math.floor(Date.now() / 1000)
  if (s.src !== 'keycloak' || !s.next || now < s.next) return s
  try {
    const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: s.rt ?? '' })
    const id = await identityFromTokens(t)
    if (`kc:${id.sub}` !== s.sub || !id.roles.length) return null
    return { ...s, roles: id.roles, rt: t.refresh_token, idt: t.id_token, next: now + REFRESH_EVERY_S }
  } catch { return null }
}
