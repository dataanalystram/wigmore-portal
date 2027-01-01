import { cookies } from 'next/headers'
import { resolvePrincipal } from '../db/withActor'
import { devPersonasEnabled } from './devPersonas'
import { refreshIfDue, type PortalRole, PORTAL_ROLES } from './keycloak'
import { readSessionToken, SESSION_COOKIE } from './session'
import type { Actor } from '../portal/types'

/**
 * Resolve the signed-in actor for this request (prompt §13 step 1-2). Identity: session cookie (Keycloak or dev
 * persona) AND its live row in portal.sessions (sign-out and "sign out everywhere" revoke it server-side). Roles: from Keycloak for Keycloak sessions; from the seeded principal for dev personas.
 * Organisations/journeys: ONLY from portal memberships and grants (a role never grants an organisation).
 */
export async function getActor(): Promise<Actor | null> {
  const jar = await cookies()
  let s = await readSessionToken(jar.get(SESSION_COOKIE)?.value)
  if (!s) return null
  if (s.src === 'dev' && !devPersonasEnabled()) return null
  if (s.src === 'keycloak') { s = await refreshIfDue(s); if (!s) return null }
  // M12: through the live server-side session named in the cookie (revoked or expired → signed out).
  const p = await resolvePrincipal(s.sub, s.sid)
  if (!p) return null
  const roles = (s.src === 'keycloak' ? s.roles ?? [] : p.roles).filter((r): r is PortalRole => (PORTAL_ROLES as readonly string[]).includes(r))
  if (!roles.length) return null
  return { principalId: p.principal_id, subject: s.sub, name: p.display_name, kind: p.kind, roles, orgIds: p.org_ids, journeyIds: p.journey_ids, preferences: p.preferences }
}
