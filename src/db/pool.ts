import pg from 'pg'
/**
 * Two connections, two privilege levels (ADR-006):
 * - appPool: PORTAL_DATABASE_URI as role portal_app (NOSUPERUSER, NOBYPASSRLS). ALL tenant reads/writes.
 * - Payload uses DATABASE_URI (owner) for configuration only; portal code never uses the owner connection.
 */
const g = globalThis as unknown as { __portalPool?: pg.Pool }
export const appPool = (): pg.Pool => {
  if (!g.__portalPool) {
    const cs = process.env.PORTAL_DATABASE_URI
    if (!cs) throw new Error('PORTAL_DATABASE_URI is not set')
    g.__portalPool = new pg.Pool({ connectionString: cs, max: 10 })
  }
  return g.__portalPool
}
