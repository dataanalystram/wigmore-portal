/**
 * M11 database and integration tests, as the non-privileged role portal_app (PORTAL_DATABASE_URI), after migrate + seed.
 * Outcome verification (services and the database's own guarantees: triggers, forced RLS, insert-only grants), the
 * engagement-to-outcome evidence chain, and assigned actions with negative permission tests.
 * Run: npx tsx --test --test-concurrency=1 scripts/db-m11-test.ts
 */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { appPool } from '../src/db/pool'
import { openSession, resolvePrincipal, withActor } from '../src/db/withActor'
import * as svc from '../src/portal/services'
import { HttpError } from '../src/portal/services'
import { ctxOf, type Actor } from '../src/portal/types'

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
/** Raw SQL as portal_app inside the actor's RLS scope; returns the Postgres error code (or 'ok'). */
const sqlAs = async (a: Actor, sql: string, params: unknown[] = []) => { try { await withActor(ctxOf(a), (t) => t.query(sql, params)); return 'ok' } catch (e) { return (e as { code?: string }).code ?? String(e) } }
const outcome = async (id: string) => (await owner.query('SELECT * FROM portal.outcomes WHERE id = $1', [id])).rows[0]

before(async () => {
  for (const k of ['priya', 'sam', 'mara', 'theo', 'alex', 'cora', 'pat', 'avery', 'ezra']) actors[k] = await actor(k)
  ids.theo = await j('Tailspin Software', 'reduce-churn')
  ids.contoso = await j('Contoso Analytics', 'cs-platform')
  ids.grr = (await owner.query(`SELECT id FROM portal.outcomes WHERE journey_id = $1 AND metric = 'Gross revenue retention'`, [ids.theo])).rows[0].id
  ids.hrs = (await owner.query(`SELECT id FROM portal.outcomes WHERE journey_id = $1 AND metric LIKE 'Hours on manual%'`, [ids.theo])).rows[0].id
})
// No process.exit() here: exiting in after() cut off the report of each file's LAST test (CI showed 25/26, 7/8, 9/10).
// Closing the pools lets the process end on its own; an unref'd timer only ends a stuck process, keeping the runner's exit code.
after(async () => { await owner.end(); await appPool().end().catch(() => {}); setTimeout(() => process.exit(process.exitCode ?? 0), 5000).unref() })

// ---------------------------------------------------------------- item 2: outcome verification
test('outcome verification: seeded history is kept per version (returned v1 with reason, pending v2) and readings come from versions', async () => {
  const d = (await svc.loadJourney(actors.theo, ids.theo))!
  const grr = d.outcomes.find((o) => o.id === ids.grr)!
  assert.equal(grr.status, 'verification_pending'); assert.equal(grr.current_version, 2)
  assert.deepEqual(grr.history.map((h) => [h.version, h.actual]), [[2, 88.5], [1, 87]])
  assert.equal(grr.history[1].reviews[0].decision, 'returned'); assert.match(grr.history[1].reviews[0].reason ?? '', /downgrades/)
  assert.deepEqual(grr.caps, { contributor: true, reviewer: false, authored: true })
  const hrs = d.outcomes.find((o) => o.id === ids.hrs)!
  assert.equal(hrs.status, 'verified'); assert.equal(hrs.verified_version, 1); assert.equal(hrs.direction, 'decrease')
  const avery = (await svc.loadJourney(actors.avery, ids.theo))!.outcomes.find((o) => o.id === ids.grr)!
  assert.deepEqual(avery.caps, { contributor: false, reviewer: true, authored: false }, 'the assigned approver is an authorised reviewer')
})

test('outcome verification: who may not verify: the customer (not a reviewer), a partner and an expired delegate (not visible: 404)', async () => {
  assert.equal(await status(svc.outcomeAction(actors.theo, ids.grr, { action: 'verify' })), 403)
  assert.equal(await status(svc.outcomeAction(actors.pat, ids.grr, { action: 'verify' })), 404)
  assert.equal(await status(svc.outcomeAction(actors.cora, ids.grr, { action: 'verify' })), 404, 'Cora’s Tailspin delegation expired')
  assert.equal(await status(svc.outcomeAction(actors.priya, ids.grr, { action: 'verify' })), 404)
  assert.equal(await status(svc.outcomeAction(actors.avery, ids.grr, { action: 'return', reason: 'no' })), 422, 'a return needs a reason')
  assert.equal((await outcome(ids.grr)).status, 'verification_pending', 'nothing changed')
})

test('outcome verification: the assigned approver verifies; outcome.verified is emitted in journey events with the achievement; audited', async () => {
  const r = await svc.outcomeAction(actors.avery, ids.grr, { action: 'verify', version: 2 }) // M12 F13: the version reviewed
  assert.deepEqual(r, { status: 'verified', version: 2 })
  const o = await outcome(ids.grr)
  assert.equal(o.status, 'verified'); assert.equal(o.verified_version, 2)
  const ev = (await owner.query(`SELECT data, actor FROM portal.journey_events WHERE journey_id = $1 AND event = 'outcome.verified' AND data->>'outcome' = $2`, [ids.theo, ids.grr])).rows
  assert.equal(ev.length, 1); assert.equal(ev[0].data.version, 2); assert.equal(ev[0].data.achievement, 'not_achieved', '88.5 % against a 91 % target'); assert.equal(ev[0].actor, actors.avery.principalId)
  assert.equal(await status(svc.outcomeAction(actors.avery, ids.grr, { action: 'verify' })), 409, 'not pending any more')
  const rows = (await owner.query(`SELECT count(*)::int n FROM portal.outcome_verifications WHERE outcome_id = $1`, [ids.grr])).rows[0].n
  assert.equal(rows, 2, 'v1 return and v2 verification both kept')
})

test('outcome verification: self-verification is denied by the service AND by the database trigger; a revision keeps the history (lower is better)', async () => {
  const oc = (await owner.query(`INSERT INTO portal.outcomes (journey_id, org_id, metric, unit, direction, baseline, target, period_start, period_end, is_demo)
    SELECT id, org_id, 'CSM admin hours per week (test)', 'hours', 'decrease', 9, 4, current_date, current_date + 60, true FROM portal.journeys WHERE id = $1 RETURNING id`, [ids.contoso])).rows[0].id
  ids.contosoOutcome = oc
  await svc.recordOutcome(actors.cora, oc, { actual: 3, evidence: 'Time tracking export (test data)' })
  await svc.outcomeAction(actors.cora, oc, { action: 'submit_evidence', reference: 'Export for four weeks (test data)' })
  await svc.outcomeAction(actors.cora, oc, { action: 'request_verification' })
  assert.equal(await status(svc.outcomeAction(actors.cora, oc, { action: 'verify' })), 403, 'Cora recorded it: no self-verification')
  const code = await sqlAs(actors.cora, `INSERT INTO portal.outcome_verifications (outcome_id, org_id, journey_id, version, decision, reviewer) SELECT id, org_id, journey_id, 1, 'verified', $2 FROM portal.outcomes WHERE id = $1`, [oc, actors.cora.principalId])
  assert.equal(code, 'P0001', 'the trigger refuses a self-verification written directly')
  await svc.outcomeAction(actors.avery, oc, { action: 'return', reason: 'Please include the support team hours as agreed.', version: 1 })
  assert.equal((await outcome(oc)).status, 'returned')
  await svc.recordOutcome(actors.sam, oc, { actual: 4, evidence: 'Time tracking export incl. support (test data)' })
  await svc.outcomeAction(actors.sam, oc, { action: 'submit_evidence', reference: 'Combined export (test data)' })
  await svc.outcomeAction(actors.sam, oc, { action: 'request_verification' })
  assert.equal(await status(svc.outcomeAction(actors.sam, oc, { action: 'verify' })), 403, 'a customer is not a reviewer')
  assert.equal(await status(svc.outcomeAction(actors.cora, oc, { action: 'verify' })), 403, 'an author of any version stays excluded')
  await svc.outcomeAction(actors.avery, oc, { action: 'verify', version: 2 })
  const d = (await svc.loadJourney(actors.sam, ids.contoso))!.outcomes.find((o) => o.id === oc)!
  assert.equal(d.status, 'verified'); assert.equal(d.verified_version, 2)
  assert.deepEqual(d.history.map((h) => [h.version, h.actual, h.reviews.map((r) => r.decision).join()]), [[2, 4, 'verified'], [1, 3, 'returned']])
  const ev = (await owner.query(`SELECT data FROM portal.journey_events WHERE event = 'outcome.verified' AND data->>'outcome' = $1`, [oc])).rows[0].data
  assert.equal(ev.achievement, 'achieved', '4 hours against a 4-hour target (lower is better)')
})

test('outcome verification: database guarantees as portal_app: insert-only history, no status or value change without its row, tenant isolation', async () => {
  const a = actors.theo
  assert.equal(await sqlAs(a, `UPDATE portal.outcome_versions SET actual = 99 WHERE outcome_id = $1`, [ids.grr]), '42501', 'versions cannot be updated')
  assert.equal(await sqlAs(a, `DELETE FROM portal.outcome_versions WHERE outcome_id = $1`, [ids.grr]), '42501', 'versions cannot be deleted')
  assert.equal(await sqlAs(actors.avery, `DELETE FROM portal.outcome_verifications WHERE outcome_id = $1`, [ids.grr]), '42501', 'verifications cannot be deleted')
  assert.equal(await sqlAs(actors.avery, `UPDATE portal.outcome_verifications SET decision = 'returned' WHERE outcome_id = $1`, [ids.grr]), '42501')
  const days = (await owner.query(`SELECT id FROM portal.outcomes WHERE journey_id = $1 AND metric LIKE 'Days of warning%'`, [ids.theo])).rows[0].id
  assert.equal(await sqlAs(a, `UPDATE portal.outcomes SET status = 'verified', verified_version = 0 WHERE id = $1`, [days]), 'P0001', 'no verified status without a review row')
  assert.equal(await sqlAs(a, `UPDATE portal.outcomes SET actual = 40 WHERE id = $1`, [days]), 'P0001', 'the value changes only with a result version')
  assert.equal(await sqlAs(a, `UPDATE portal.outcomes SET status = 'verification_pending' WHERE id = $1`, [days]), 'P0001', 'no skipping states')
  assert.equal(await sqlAs(a, `INSERT INTO portal.outcome_versions (outcome_id, org_id, journey_id, version, kind, actual, source, created_by) SELECT id, org_id, journey_id, 1, 'result', 10, 'forged author', $2 FROM portal.outcomes WHERE id = $1`, [days, actors.avery.principalId]), 'P0001', 'author must be the acting principal')
  const seen = await withActor(ctxOf(actors.priya), async (t) => (await t.query(`SELECT count(*)::int n FROM portal.outcome_versions WHERE outcome_id = $1`, [ids.grr])).rows[0].n)
  assert.equal(seen, 0, 'another organisation sees no versions')
  const reviewer = await withActor(ctxOf(actors.priya), async (t) => (await t.query(`SELECT portal.is_outcome_reviewer($1, (SELECT org_id FROM portal.journeys WHERE id = $2 LIMIT 1)) AS ok`, [actors.avery.principalId, ids.theo])).rows[0].ok)
  assert.equal(reviewer, false, 'the reviewer lookup answers only about the caller')
  const forced = (await owner.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'portal' AND c.relname IN ('outcome_versions','outcome_verifications') AND c.relrowsecurity AND c.relforcerowsecurity`)).rows[0].n
  assert.equal(forced, 2, 'RLS enabled and forced on both tables')
})

// ---------------------------------------------------------------- item 3: engagement-to-outcome evidence chain
import * as eng from '../src/portal/engagement'
const C1 = '00000000-0000-4000-8000-00000000c001', C2 = '00000000-0000-4000-8000-00000000c002', C3 = '00000000-0000-4000-8000-00000000c003'
test('evidence chain: event → rule → shown → interaction → measured → verified, joined on correlation and journey ids, in the approver’s scope', async () => {
  const c = await eng.evidenceChain(actors.avery, { days: 30 })
  const r1 = c.rows.find((r) => r.correlation_id === C1)!, r2 = c.rows.find((r) => r.correlation_id === C2)!, r3 = c.rows.find((r) => r.correlation_id === C3)!
  assert.ok(r1 && r2 && r3, 'all three seeded decisions in scope')
  assert.equal(r1.rule_id, 'journey-deliver-banner'); assert.equal(r1.trigger, 'portal_visit'); assert.equal(r1.impressions, 1); assert.equal(r1.clicks, 1); assert.equal(r1.dismissals, 0)
  assert.ok(r1.measured >= 3, `results recorded after the first decision: ${r1.measured}`); assert.ok(r1.verified >= 1, 'a verified result after it')
  assert.equal(r2.impressions, 1); assert.equal(r2.dismissals, 1); assert.ok(r2.measured >= 1)
  assert.equal(r3.impressions, 0, 'eligible but never shown (internal notification)')
  assert.ok(c.report.eligible >= 3 && c.report.shown >= 2 && c.report.shown <= c.report.eligible, JSON.stringify(c.report))
  assert.ok(c.report.journeysVerified >= 1 && c.report.journeysVerified <= c.report.journeysShown, 'verified outcomes counted over journeys shown an engagement')
  assert.deepEqual(c.report, eng.chainReport(c.rows), 'the report is computed from exactly the rows listed')
})
test('evidence chain: tenant-safe (consultant sees only delegated organisations, admin sees none) and internal personas only', async () => {
  const cora = await eng.evidenceChain(actors.cora, { days: 30 })
  assert.ok(cora.rows.some((r) => r.correlation_id === C3), 'Contoso decision visible to its delegated consultant')
  assert.ok(!cora.rows.some((r) => r.correlation_id === C1 || r.correlation_id === C2), 'Tailspin decisions are not (expired delegation)')
  const ezra = await eng.evidenceChain(actors.ezra, { days: 30 })
  assert.equal(ezra.rows.filter((r) => [C1, C2, C3].includes(r.correlation_id)).length, 0)
  assert.equal(await status(eng.evidenceChain(actors.theo, {})), 403); assert.equal(await status(eng.evidenceChain(actors.priya, {})), 403)
})

// ---------------------------------------------------------------- item 4: assigned actions (demonstration routing)
import * as acts from '../src/portal/actions'
test('assigned actions: routed to the right people; derived reviews follow their subject; the result author is never routed a verification', async () => {
  const av = await acts.listActions(actors.avery)
  const cr = av.find((r) => r.kind === 'commercial_review' && r.journey_id === ids.contoso)!
  assert.ok(cr && cr.mine, 'seeded commercial review assigned to the approver')
  // db-test.ts (earlier in this job) may already have reviewed this proposal: the action follows its subject either way.
  const pr = (await owner.query(`SELECT status, current_version FROM portal.proposals WHERE id = $1`, [cr.subject_id])).rows[0]
  const reviewed = (await owner.query(`SELECT count(*)::int n FROM portal.approvals WHERE proposal_id = $1 AND version = 1`, [cr.subject_id])).rows[0].n > 0
  assert.equal(cr.status, reviewed ? 'completed' : pr.status === 'in_review' && pr.current_version === 1 ? 'open' : 'cancelled', `derived from the proposal (${pr.status} v${pr.current_version}, reviewed ${reviewed})`)
  const grrV2 = av.find((r) => r.kind === 'outcome_verification' && r.subject_id === ids.grr && r.subject_version === 2)!
  assert.equal(grrV2.status, 'completed', 'verified earlier in this file: the action completed with it')
  const cv = av.filter((r) => r.kind === 'outcome_verification' && r.subject_id === ids.contosoOutcome).map((r) => [r.subject_version, r.status])
  assert.deepEqual(cv.sort(), [[1, 'completed'], [2, 'completed']], 'one routed verification per requested version, both closed by the reviews')
  const coraRouted = await owner.query(`SELECT count(*)::int n FROM portal.assigned_actions WHERE kind = 'outcome_verification' AND subject_id = $1 AND assignee = $2`, [ids.contosoOutcome, actors.cora.principalId])
  assert.equal(coraRouted.rows[0].n, 0, 'Cora recorded v1, so she is never asked to verify this outcome')
  const before = await owner.query(`SELECT count(*)::int n FROM portal.assigned_actions WHERE kind = 'help_request' AND journey_id = (SELECT id FROM portal.journeys j WHERE j.objective_key = 'improve-education' AND j.org_id = (SELECT id FROM portal.organizations WHERE name = 'Contoso Analytics') ORDER BY started_at LIMIT 1) AND dedupe_key LIKE 'help:%'`)
  const jSam = await j('Contoso Analytics', 'improve-education')
  await (await import('../src/portal/engagement')).requestHelp(actors.sam, jSam, {})
  await (await import('../src/portal/engagement')).requestHelp(actors.sam, jSam, {})
  const after = (await owner.query(`SELECT count(*)::int n FROM portal.assigned_actions WHERE kind = 'help_request' AND journey_id = $1 AND dedupe_key LIKE 'help:%'`, [jSam])).rows[0].n
  assert.equal(after, Math.max(before.rows[0].n, 1), 'one routed help action per journey per day, however often help is asked')
  assert.equal((await owner.query(`SELECT count(*)::int n FROM portal.assigned_actions WHERE kind = 'help_request' AND journey_id = $1 AND assignee <> $2`, [jSam, actors.cora.principalId])).rows[0].n, 0, 'only the delegated consultant')
})

test('assigned actions: the assignee responds, requests a correction and completes; history is kept; the customer is told', async () => {
  const jSam = await j('Contoso Analytics', 'improve-education')
  const help = (await acts.listActions(actors.cora)).find((r) => r.kind === 'help_request' && r.journey_id === jSam && r.mine && r.status === 'open')!
  assert.ok(help, 'open help request assigned to the consultant')
  assert.deepEqual(await acts.moveAction(actors.cora, help.id, { move: 'respond', note: 'I can walk you through the Skilljar report on Tuesday.' }), { status: 'responded' })
  assert.deepEqual(await acts.moveAction(actors.cora, help.id, { move: 'request_correction', note: 'Please correct the completion rate: it looks like a count, not a %.' }), { status: 'correction_requested' })
  const msg = (await owner.query(`SELECT count(*)::int n FROM portal.engagements WHERE journey_id = $1 AND recipient = $2 AND template_key IN ('action-response','action-correction')`, [jSam, actors.sam.principalId])).rows[0].n
  assert.ok(msg >= 2, 'the customer received the response and the correction request')
  assert.deepEqual(await acts.moveAction(actors.cora, help.id, { move: 'complete' }), { status: 'completed' })
  assert.equal(await status(acts.moveAction(actors.cora, help.id, { move: 'respond', note: 'One more thing to add' })), 409, 'closed')
  const row = (await acts.listActions(actors.sam)).find((r) => r.id === help.id)!
  assert.equal(row.mine, false); assert.equal(row.status, 'completed', 'the customer sees the status of help on their journey')
  assert.deepEqual(row.history.map((h) => h.to_status), ['open', 'responded', 'correction_requested', 'completed'])
})

test('assigned actions: negative permissions: customer, other reviewer, partner, outsider, admin; and the database refuses direct writes', async () => {
  const cr = (await acts.listActions(actors.avery)).find((r) => r.kind === 'commercial_review' && r.journey_id === ids.contoso)!
  const jSam = await j('Contoso Analytics', 'improve-education')
  const help = (await owner.query(`SELECT id FROM portal.assigned_actions WHERE kind = 'help_request' AND journey_id = $1 AND status = 'open' LIMIT 1`, [jSam])).rows[0]?.id
    ?? (await owner.query(`SELECT id FROM portal.assigned_actions WHERE kind = 'help_request' AND journey_id = $1 LIMIT 1`, [jSam])).rows[0].id
  const denials = async (who: string) => (await owner.query(`SELECT count(*)::int n FROM portal.audit_events WHERE actor = $1 AND resource = 'assigned_action' AND resource_id = $2 AND result = 'denied'`, [actors[who].principalId, help])).rows[0].n as number
  const before0 = { sam: await denials('sam'), priya: await denials('priya') }
  assert.equal(await status(acts.moveAction(actors.sam, help, { move: 'complete' })), 403, 'the customer is not the assignee')
  assert.equal(await status(acts.moveAction(actors.avery, help, { move: 'complete' })), 403, 'another internal person is not the assignee')
  assert.equal(await status(acts.moveAction(actors.pat, help, { move: 'complete' })), 404, 'partner: not visible')
  assert.equal(await status(acts.moveAction(actors.priya, help, { move: 'complete' })), 404, 'other organisation: not visible')
  assert.equal(await status(acts.moveAction(actors.avery, cr.id, { move: 'complete' })), 409, 'a commercial review completes with its review, not by hand')
  // Denials survive the rollback of the transaction that refused them (repo.tx writes them again afterwards).
  assert.equal(await denials('sam'), before0.sam + 1, 'the customer’s 403 is audited')
  assert.equal(await denials('priya'), before0.priya + 1, 'the outsider’s 404 is audited (ids only, no org)')
  assert.equal((await owner.query(`SELECT count(*)::int n FROM portal.audit_events WHERE actor = $1 AND resource_id = $2 AND result = 'denied' AND org_id IS NOT NULL`, [actors.priya.principalId, help])).rows[0].n, 0, 'an out-of-scope denial records no organisation')
  assert.deepEqual(await acts.listActions(actors.pat), [], 'a partner holds no organisation scope')
  assert.equal(await status(acts.listActions(actors.ezra)), 403)
  // Direct SQL as portal_app.
  const st0 = (await owner.query('SELECT status FROM portal.assigned_actions WHERE id = $1', [cr.id])).rows[0].status
  assert.equal(await sqlAs(actors.sam, `UPDATE portal.assigned_actions SET status = 'completed' WHERE id = $1`, [cr.id]), 'ok', 'RLS: the update matches no row for a non-assignee')
  assert.equal((await owner.query('SELECT status FROM portal.assigned_actions WHERE id = $1', [cr.id])).rows[0].status, st0, 'unchanged')
  assert.equal(await sqlAs(actors.avery, `UPDATE portal.assigned_actions SET status = 'completed' WHERE id = $1`, [cr.id]), 'P0001', 'derived actions never move by hand')
  const open = (await owner.query(`INSERT INTO portal.assigned_actions (org_id, journey_id, kind, subject_id, assignee, due_date, dedupe_key) SELECT org_id, id, 'discovery_review', id::text, $2, current_date + 3, 'db-test:' || gen_random_uuid() FROM portal.journeys WHERE id = $1 RETURNING id`, [jSam, actors.cora.principalId])).rows[0].id
  assert.equal(await sqlAs(actors.cora, `UPDATE portal.assigned_actions SET status = 'completed' WHERE id = $1`, [open]), 'P0001', 'a move needs its history row')
  assert.equal(await sqlAs(actors.cora, `UPDATE portal.assigned_actions SET assignee = $2 WHERE id = $1`, [open, actors.avery.principalId]), '42501', 'only the status column is writable')
  assert.equal(await sqlAs(actors.cora, `DELETE FROM portal.assigned_action_history WHERE action_id = $1`, [open]), '42501', 'history cannot be deleted')
  assert.equal(await sqlAs(actors.sam, `INSERT INTO portal.assigned_action_history (action_id, org_id, journey_id, from_status, to_status, actor) SELECT id, org_id, journey_id, 'open', 'completed', $2 FROM portal.assigned_actions WHERE id = $1`, [open, actors.sam.principalId]), 'P0001', 'only the assignee records a move')
  assert.equal(await sqlAs(actors.cora, `INSERT INTO portal.assigned_action_history (action_id, org_id, journey_id, from_status, to_status, actor) SELECT id, org_id, journey_id, 'open', 'completed', $2 FROM portal.assigned_actions WHERE id = $1`, [open, actors.avery.principalId]), 'P0001', 'history is written as the acting principal (trigger, before RLS)')
  const forced = (await owner.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'portal' AND c.relname IN ('assigned_actions','assigned_action_history') AND c.relrowsecurity AND c.relforcerowsecurity`)).rows[0].n
  assert.equal(forced, 2)
})
