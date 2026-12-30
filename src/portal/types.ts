import type { PortalRole } from '../auth/keycloak'
export type Actor = {
  principalId: string; subject: string; name: string; kind: 'external' | 'internal'
  roles: PortalRole[]; orgIds: string[]; journeyIds: string[]; preferences: Record<string, unknown>
}
export const isInternal = (a: Actor) => a.roles.some((r) => ['consultant', 'approver', 'gainsight_ae', 'experience_admin'].includes(r))
export const has = (a: Actor | null, ...r: PortalRole[]) => !!a && a.roles.some((x) => r.includes(x))
/** Roles that may change journey content (answers, drafts). Partners may answer within a granted journey. */
export const canContribute = (a: Actor) => has(a, 'prospect', 'customer', 'gainsight_ae', 'consultant', 'partner')
export const canAuthorProposal = (a: Actor) => has(a, 'prospect', 'customer', 'gainsight_ae', 'consultant')
export const ctxOf = (a: Actor) => ({ principalId: a.principalId, orgIds: a.orgIds, journeyIds: a.journeyIds })
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
