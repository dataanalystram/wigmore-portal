import type pg from 'pg'
import { appPool } from './pool'

export type DbContext = { principalId: string; orgIds: string[]; journeyIds: string[] }
export type Tx = pg.PoolClient

/**
 * Run fn in ONE transaction with the actor's scope set transaction-locally (set_config(..., true)), so RLS policies
 * see exactly the organisations/journeys this actor may access. Safe with poolers in transaction mode.
 * Values are passed as bind parameters (never interpolated).
 */
export async function withActor<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>, pool: pg.Pool = appPool()): Promise<T> {
  const tx = await pool.connect()
  try {
    await tx.query('BEGIN')
    await tx.query(
      `SELECT set_config('portal.principal_id', $1, true), set_config('portal.org_ids', $2, true), set_config('portal.journey_ids', $3, true)`,
      [ctx.principalId, `{${ctx.orgIds.join(',')}}`, `{${ctx.journeyIds.join(',')}}`],
    )
    const out = await fn(tx)
    await tx.query('COMMIT')
    return out
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    tx.release()
  }
}

const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export type ResolvedPrincipal = { principal_id: string; display_name: string; kind: 'external' | 'internal'; roles: string[]; preferences: Record<string, unknown>; org_ids: string[]; journey_ids: string[] }
/**
 * Identity lookup before a scope exists (db/portal/008): SECURITY DEFINER function returning one principal's access only,
 * and only through a live (not revoked, not expired) session of that subject. No session id, no principal.
 */
export async function resolvePrincipal(subject: string, sessionId: string | undefined | null, pool: pg.Pool = appPool()): Promise<ResolvedPrincipal | null> {
  if (!sessionId || !SID.test(sessionId)) return null
  const r = await pool.query('SELECT * FROM portal.resolve_principal($1, $2)', [subject, sessionId])
  return (r.rows[0] as ResolvedPrincipal | undefined) ?? null
}
/** Open a server-side session for a provisioned subject (sign-in); null when the subject is not provisioned. */
export async function openSession(subject: string, ttlSeconds: number, pool: pg.Pool = appPool()): Promise<string | null> {
  const r = await pool.query('SELECT portal.open_session($1, $2) AS id', [subject, ttlSeconds])
  return (r.rows[0]?.id as string | null) ?? null
}
/** Revoke this session, or every live session of its principal (sign out everywhere). Returns how many were revoked. */
export async function revokeSession(subject: string, sessionId: string | undefined | null, everywhere: boolean, pool: pg.Pool = appPool()): Promise<number> {
  if (!sessionId || !SID.test(sessionId)) return 0
  const r = await pool.query('SELECT portal.revoke_session($1, $2, $3) AS n', [subject, sessionId, everywhere])
  return Number(r.rows[0]?.n ?? 0)
}
