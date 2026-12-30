/**
 * Apply db/portal/*.sql in name order as the database owner (DATABASE_URI), recording name + sha256 in
 * portal.schema_migrations. A changed checksum for an applied file is an error (migrations are append-only).
 * Then set the portal_app password from PORTAL_APP_PASSWORD (never printed). Usage: npx tsx scripts/portal-migrate.ts [--status]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import pg from 'pg'

const dir = new URL('../db/portal/', import.meta.url)
const files = readdirSync(dir).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort()
const client = new pg.Client({ connectionString: process.env.DATABASE_URI })
await client.connect()
await client.query('CREATE SCHEMA IF NOT EXISTS portal')
await client.query('CREATE TABLE IF NOT EXISTS portal.schema_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())')
const applied = new Map((await client.query('SELECT name, sha256 FROM portal.schema_migrations')).rows.map((r) => [r.name, r.sha256]))
let ran = 0
for (const f of files) {
  const sql = readFileSync(new URL(f, dir), 'utf8')
  const sum = createHash('sha256').update(sql).digest('hex')
  if (applied.has(f)) {
    if (applied.get(f) !== sum) { console.error(`portal-migrate: ${f} changed after it was applied (checksum mismatch)`); process.exit(1) }
    continue
  }
  if (process.argv.includes('--status')) { console.log(`pending ${f}`); continue }
  await client.query('BEGIN')
  try {
    await client.query(sql)
    await client.query('INSERT INTO portal.schema_migrations (name, sha256) VALUES ($1, $2)', [f, sum])
    await client.query('COMMIT'); ran++
    console.log(`applied ${f}`)
  } catch (e) { await client.query('ROLLBACK'); console.error(`portal-migrate: ${f} failed: ${(e as Error).message}`); process.exit(1) }
}
const pw = process.env.PORTAL_APP_PASSWORD
if (pw && !process.argv.includes('--status')) {
  await client.query(`ALTER ROLE portal_app PASSWORD ${client.escapeLiteral(pw)}`)
}
const n = (await client.query('SELECT count(*)::int AS n FROM portal.schema_migrations')).rows[0].n
console.log(`portal-migrate: ${ran} applied now, ${n}/${files.length} recorded`)
await client.end()
if (n !== files.length) process.exit(1)
