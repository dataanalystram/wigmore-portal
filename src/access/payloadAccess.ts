import type { Access, FieldAccess } from 'payload'
/**
 * Payload admin roles (same helper shape as the website's src/access/roles.ts).
 * - experience_admin: configure objectives, questions, journeys, rules, content, engagements, packages.
 * - editor: content variants only.  - portal_runtime: synthetic in-process identity the portal uses for reads.
 * Experience admins get NO access to customer data: that lives in the portal schema behind RLS.
 */
export const PAYLOAD_ROLES = ['experience_admin', 'editor', 'portal_runtime'] as const
export type PayloadRole = (typeof PAYLOAD_ROLES)[number]
type MaybeUser = object | null | undefined
const rolesOf = (u: MaybeUser): string[] => (u && 'roles' in u && Array.isArray((u as { roles?: unknown }).roles) ? (u as { roles: string[] }).roles : [])
export const hasRole = (u: MaybeUser, ...r: PayloadRole[]) => rolesOf(u).some((x) => (r as string[]).includes(x))
export const isAdmin: Access = ({ req }) => hasRole(req.user, 'experience_admin')
export const isEditorOrAdmin: Access = ({ req }) => hasRole(req.user, 'experience_admin', 'editor')
/** Published docs for anyone; drafts for admins/editors. */
export const publishedOrStaff: Access = ({ req }) => (hasRole(req.user, 'experience_admin', 'editor') ? true : { _status: { equals: 'published' } })
/** Runtime + staff only (rules, engagement templates, packages are not public API). */
export const runtimeOrStaff: Access = ({ req }) => {
  if (hasRole(req.user, 'experience_admin', 'editor')) return true
  if (hasRole(req.user, 'portal_runtime')) return { _status: { equals: 'published' } }
  return false
}
export const adminField: FieldAccess = ({ req }) => hasRole(req.user, 'experience_admin')
/** In-process identity for portal reads with overrideAccess:false. Never a real login. */
export const RUNTIME_USER = { id: 0, collection: 'users', email: 'portal-runtime@example.test', roles: ['portal_runtime'] } as const
