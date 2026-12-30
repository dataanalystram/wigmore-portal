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

/** Identity lookup before a scope exists: SECURITY DEFINER function returning one principal's access only. */
export async function resolvePrincipal(subject: string, pool: pg.Pool = appPool()) {
  const r = await pool.query('SELECT * FROM portal.resolve_principal($1)', [subject])
  return (r.rows[0] as undefined | { principal_id: string; display_name: string; kind: 'external' | 'internal'; roles: string[]; preferences: Record<string, unknown>; org_ids: string[]; journey_ids: string[] }) ?? null
}
