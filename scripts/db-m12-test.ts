/**
 * M12 database tests, as the non-privileged role portal_app (PORTAL_DATABASE_URI), after migrate + seed and after the
 * earlier DB suites. Decepticon-method review findings F12, F13, F14 and F16 (docs/SECURITY-REVIEW.md): each test states
 * the exploit and fails while the finding is open. The owner connection (DATABASE_URI) only arranges fixtures and plays
 * the "other transaction" in race tests.
 * Run: npx tsx --test --test-concurrency=1 scripts/db-m12-test.ts
 */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { appPool } from '../src/db/pool'
import { openSession, resolvePrincipal, revokeSession } from '../src/db/withActor'
import * as svc from '../src/portal/services'
import { HttpError } from '../src/portal/services'
import { recordInteraction } from '../src/portal/engagement'
import type { Actor } from '../src/portal/types'

const owner = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const actors: Record<string, Actor> = {}
const ids: Record<string, string> = {}
async function actor(key: string): Promise<Actor> {
  const p = await resolvePrincipal(`dev:${key}`, await openSession(`dev:${key}`, 3600)) // M12: through a live session
  assert.ok(p, `persona ${key} seeded`)
  return { principalId: p.principal_id, subject: `dev:${key}`, name: p.display_name, kind: p.kind, roles: p.roles as never, orgIds: p.org_ids, journeyIds: p.journey_ids, preferences: p.preferences }
}
const j = async (org: string, objective: string) => (await owner.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = $1 AND j.objective_key = $2 ORDER BY j.started_at LIMIT 1`, [org, objective])).rows[0].id as string
const status = async (p: Promise<unknown>) => { try { await p; return 200 } catch (e) { if (e instanceof HttpError) return e.status; throw e } }
const stageOf = async (id: string) => (await owner.query('SELECT stage FROM portal.journeys WHERE id = $1', [id])).rows[0].stage as string
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Run sql as the owner in a transaction that is always rolled back; the Postgres error code, or 'ok'. */
async function ownerTry(sql: string, params: unknown[] = []) {
  const c = await owner.connect()
  try { await c.query('BEGIN'); await c.query(sql, params); return 'ok' } catch (e) { return (e as { code?: string }).code ?? String(e) } finally { await c.query('ROLLBACK').catch(() => {}); c.release() }
}

before(async () => {
  for (const k of ['sam', 'theo', 'cora', 'avery']) actors[k] = await actor(k)
  ids.contoso = await j('Contoso Analytics', 'cs-platform') // seeded in 'approve' with a proposal in review, discovery complete
  ids.theo = await j('Tailspin Software', 'reduce-churn')   // seeded in 'deliver'
})
after(async () => { await owner.end(); await appPool().end().catch(() => {}); setTimeout(() => process.exit(process.exitCode ?? 0), 5000).unref() })

// ---------------------------------------------------------------- F12: completeDiscovery has no stage guard
test('F12 completeDiscovery: a journey past the editable stages (approve, deliver, measure) cannot be pulled back to recommend', async () => {
  // Exploit: the customer POSTs /portal-api/journeys/:id/complete on a journey whose proposal is in commercial review; the
  // journey drops back to 'recommend', answers become editable again and the in-review scope no longer matches them.
  await owner.query(`UPDATE portal.journeys SET stage = 'approve' WHERE id = $1`, [ids.contoso])
  const recs = async (id: string) => (await owner.query('SELECT count(*)::int n FROM portal.recommendations WHERE journey_id = $1', [id])).rows[0].n as number
  const before = await recs(ids.contoso)
  assert.equal(await status(svc.completeDiscovery(actors.sam, ids.contoso)), 409, 'approve: refused with 409')
  assert.equal(await stageOf(ids.contoso), 'approve', 'stage unchanged')
  assert.equal(await recs(ids.contoso), before, 'no new recommendation')
  for (const st of ['deliver', 'measure']) {
    const was = await stageOf(ids.theo)
    await owner.query('UPDATE portal.journeys SET stage = $2 WHERE id = $1', [ids.theo, st])
    assert.equal(await status(svc.completeDiscovery(actors.theo, ids.theo)), 409, `${st}: refused with 409`)
    assert.equal(await stageOf(ids.theo), st, `${st}: stage unchanged`)
    await owner.query('UPDATE portal.journeys SET stage = $2 WHERE id = $1', [ids.theo, was])
  }
})

test('F12 completeDiscovery: the journey row is locked, so a stage change committed meanwhile (proposal submitted) is seen and refused', async () => {
  // Race: completeDiscovery reads 'validate' while another transaction moves the journey to 'approve' (a proposal is
  // submitted). Without a row lock it then overwrites 'approve' with 'recommend' after the other transaction commits.
  await owner.query(`UPDATE portal.journeys SET stage = 'validate' WHERE id = $1`, [ids.contoso])
  const other = await owner.connect()
  try {
    await other.query('BEGIN')
    await other.query('SELECT 1 FROM portal.journeys WHERE id = $1 FOR UPDATE', [ids.contoso])
    await other.query(`UPDATE portal.journeys SET stage = 'approve', updated_at = now() WHERE id = $1`, [ids.contoso])
    const p = status(svc.completeDiscovery(actors.sam, ids.contoso))
    await sleep(400)
    await other.query('COMMIT')
    assert.equal(await p, 409, 'completeDiscovery waited for the lock and refused the now-approve journey')
  } finally { other.release() }
  assert.equal(await stageOf(ids.contoso), 'approve', 'the submitted stage is kept')
})

// ---------------------------------------------------------------- F13: verify/return bound to the version the reviewer saw
test('F13 outcome verification: a verify (or return) for a version that is no longer current is refused with 409; the version is required', async () => {
  // Exploit: the reviewer opens v1 (pending). Meanwhile the customer records v2, evidences it and requests verification.
  // The reviewer's "Verify" (for v1) then verifies v2, which they never saw.
  const oc = (await owner.query(`INSERT INTO portal.outcomes (journey_id, org_id, metric, unit, direction, baseline, target, period_start, period_end, is_demo)
    SELECT id, org_id, 'Renewal forecast accuracy (M12 test)', '%', 'increase', 60, 80, current_date, current_date + 60, true FROM portal.journeys WHERE id = $1 RETURNING id`, [ids.theo])).rows[0].id as string
  const cycle = async (actual: number) => {
    await svc.recordOutcome(actors.theo, oc, { actual, evidence: `Forecast export ${actual} (test data)` })
    await svc.outcomeAction(actors.theo, oc, { action: 'submit_evidence', reference: `Forecast report ${actual} (test data)` })
    await svc.outcomeAction(actors.theo, oc, { action: 'request_verification' })
  }
  await cycle(70)
  const seen = (await owner.query('SELECT current_version FROM portal.outcomes WHERE id = $1', [oc])).rows[0].current_version as number
  await cycle(79) // v(seen+1) is now pending
  const verify = (version?: number) => svc.outcomeAction(actors.avery, oc, { action: 'verify', ...(version === undefined ? {} : { version }) })
  assert.equal(await status(verify(seen)), 409, 'stale verify refused')
  assert.equal(await status(svc.outcomeAction(actors.avery, oc, { action: 'return', reason: 'Use the audited report please.', version: seen })), 409, 'stale return refused')
  assert.equal(await status(verify()), 422, 'a verify without the version it is for is refused')
  const o = (await owner.query('SELECT status, verified_version, current_version FROM portal.outcomes WHERE id = $1', [oc])).rows[0]
  assert.equal(o.status, 'verification_pending'); assert.equal(o.verified_version, null); assert.equal(o.current_version, seen + 1)
  assert.equal((await owner.query('SELECT count(*)::int n FROM portal.outcome_verifications WHERE outcome_id = $1', [oc])).rows[0].n, 0, 'no review row written')
  assert.equal(await status(verify(seen + 1)), 200, 'the current version verifies')
  assert.equal((await owner.query('SELECT verified_version FROM portal.outcomes WHERE id = $1', [oc])).rows[0].verified_version, seen + 1)
})

// ---------------------------------------------------------------- F14: one live proposal per journey
test('F14 proposals: the database refuses a second live proposal for a journey (partial unique index), even with direct SQL', async () => {
  const live = (await owner.query(`SELECT org_id, created_by FROM portal.proposals WHERE journey_id = $1 AND status NOT IN ('rejected','withdrawn') LIMIT 1`, [ids.contoso])).rows[0]
  assert.ok(live, 'fixture: the Contoso migration journey has a live proposal')
  assert.equal(await ownerTry(`INSERT INTO portal.proposals (journey_id, org_id, status, current_version, created_by) VALUES ($1,$2,'draft',1,$3)`, [ids.contoso, live.org_id, live.created_by]), '23505', 'second live proposal refused (unique violation)')
  assert.equal(await ownerTry(`INSERT INTO portal.proposals (journey_id, org_id, status, current_version, created_by) VALUES ($1,$2,'withdrawn',1,$3)`, [ids.contoso, live.org_id, live.created_by]), 'ok', 'a withdrawn (not live) proposal may sit beside it')
})

test('F14 proposals: two concurrent "prepare draft" requests on one journey create exactly one live proposal; the other gets 409', async () => {
  // Exploit: createDraftProposal checks "no live proposal" and then inserts; two requests in flight both pass the check.
  await owner.query(`UPDATE portal.proposals SET status = 'withdrawn', updated_at = now() WHERE journey_id = $1 AND status NOT IN ('rejected','withdrawn','accepted')`, [ids.contoso])
  await owner.query(`UPDATE portal.journeys SET stage = 'recommend' WHERE id = $1`, [ids.contoso])
  const results = (await Promise.all([1, 2, 3, 4].map(() => status(svc.createDraftProposal(actors.cora, ids.contoso))))).sort()
  const live = (await owner.query(`SELECT count(*)::int n FROM portal.proposals WHERE journey_id = $1 AND status NOT IN ('rejected','withdrawn')`, [ids.contoso])).rows[0].n
  assert.equal(live, 1, `exactly one live proposal (statuses ${results.join(',')})`)
  assert.deepEqual(results, [200, 409, 409, 409])
})

// ---------------------------------------------------------------- F16: engagement interaction dedupe
const CLICKED = '00000000-0000-4000-8000-00000000c001' // seeded decision shown to Theo (journey-deliver-banner)
const interactions = async (kind: string) => (await owner.query(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event = $2 AND data->>'correlationId' = $3`, [actors.theo.principalId, `engagement_${kind}`, CLICKED])).rows[0].n as number

test('F16 engagement interactions: the database refuses a duplicate interaction (same person, kind and decision), even with direct SQL', async () => {
  assert.equal(await interactions('clicked'), 1, 'fixture: one seeded click')
  assert.equal(await ownerTry(`INSERT INTO portal.journey_events (org_id, journey_id, event, actor, data) SELECT org_id, journey_id, event, actor, data FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_clicked' AND data->>'correlationId' = $2 LIMIT 1`, [actors.theo.principalId, CLICKED]), '23505', 'duplicate click refused (unique violation)')
})

test('F16 engagement interactions: concurrent identical interactions record exactly one event; the rest answer recorded:false', async () => {
  // Exploit: recordInteraction checks for an earlier event and then inserts; parallel requests all pass the check and
  // inflate the evidence chain's interaction counts (docs/WORKFLOW.md evidence chain).
  assert.equal(await interactions('completed'), 0, 'fixture: no completion yet')
  const r = await Promise.all(Array.from({ length: 8 }, () => recordInteraction(actors.theo, { kind: 'completed', correlationId: CLICKED, ruleId: 'journey-deliver-banner' })))
  assert.equal(await interactions('completed'), 1, 'one event')
  assert.equal(r.filter((x) => x.recorded).length, 1, 'one request says recorded')
  assert.deepEqual(await recordInteraction(actors.theo, { kind: 'completed', correlationId: CLICKED, ruleId: 'journey-deliver-banner' }), { recorded: false }, 'a later repeat is a no-op')
})

// ---------------------------------------------------------------- M12 item 3: server-side session revocation (db/portal/008)
const resolves = async (subject: string, sid: string | null) => (await resolvePrincipal(subject, sid)) !== null

test('sessions: portal_app has no direct access to portal.sessions (no grant, forced RLS); only the three functions reach it', async () => {
  const app = appPool()
  for (const sql of ['SELECT * FROM portal.sessions', `INSERT INTO portal.sessions (principal_id, expires_at) VALUES ('${actors.sam.principalId}', now())`, 'UPDATE portal.sessions SET revoked_at = NULL', 'DELETE FROM portal.sessions'])
    await assert.rejects(app.query(sql), (e: { code?: string }) => e.code === '42501', sql.split(' ')[0])
  const t = (await owner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'portal.sessions'::regclass`)).rows[0]
  assert.deepEqual(t, { relrowsecurity: true, relforcerowsecurity: true })
  assert.equal(await openSession('dev:nobody-here', 600), null, 'an unknown subject gets no session')
  await assert.rejects(openSession('dev:sam', 30), (e: { code?: string }) => e.code === 'P0001', 'lifetime below a minute refused')
  await assert.rejects(openSession('dev:sam', 90000), (e: { code?: string }) => e.code === 'P0001', 'lifetime above a day refused')
})

test('sessions: sign-out revokes that session only; a copy of its cookie no longer resolves, other sessions still do', async () => {
  const a = await openSession('dev:sam', 600), b = await openSession('dev:sam', 600)
  assert.ok(a && b && a !== b)
  assert.equal(await resolves('dev:sam', a), true); assert.equal(await resolves('dev:sam', b), true)
  assert.equal(await revokeSession('dev:sam', a, false), 1)
  assert.equal(await resolves('dev:sam', a), false, 'revoked session refused')
  assert.equal(await resolves('dev:sam', b), true, 'the other browser stays signed in')
  assert.equal(await revokeSession('dev:sam', a, true), 0, 'a revoked session cannot sign anyone out everywhere')
  assert.equal(await resolves('dev:sam', b), true)
  assert.equal(await resolves('dev:sam', null), false, 'no session id, no principal')
  assert.equal(await resolves('dev:sam', 'not-a-uuid'), false)
})

test('sessions: sign out everywhere revokes every live session of that person and nobody else\'s; a wrong subject revokes nothing', async () => {
  const s1 = await openSession('dev:theo', 600), s2 = await openSession('dev:theo', 600), other = await openSession('dev:sam', 600)
  assert.equal(await revokeSession('dev:sam', s1, true), 0, "Sam cannot end Theo's sessions with Theo's session id")
  assert.equal(await resolves('dev:theo', s1), true)
  const n = await revokeSession('dev:theo', s1, true)
  assert.ok(n >= 2, `revoked ${n}`)
  assert.equal(await resolves('dev:theo', s1), false); assert.equal(await resolves('dev:theo', s2), false)
  assert.equal(await resolves('dev:sam', other), true, 'other people stay signed in')
  const reasons = (await owner.query(`SELECT revoked_reason, count(*)::int n FROM portal.sessions WHERE id = ANY($1::uuid[]) GROUP BY 1`, [[s1, s2]])).rows
  assert.deepEqual(reasons, [{ revoked_reason: 'sign_out_everywhere', n: 2 }])
  assert.ok(await resolves('dev:theo', await openSession('dev:theo', 600)), 'signing in again works')
})

test('sessions: an expired session is refused even though the cookie is still sealed and unexpired', async () => {
  const sid = await openSession('dev:cora', 600)
  assert.equal(await resolves('dev:cora', sid), true)
  await owner.query(`UPDATE portal.sessions SET expires_at = now() - interval '1 second' WHERE id = $1`, [sid])
  assert.equal(await resolves('dev:cora', sid), false)
})
