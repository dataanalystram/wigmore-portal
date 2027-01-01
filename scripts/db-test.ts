/**
 * Database and integration tests against a real Postgres, as the NON-privileged role portal_app (PORTAL_DATABASE_URI).
 * The owner connection (DATABASE_URI) is used only to look up seeded ids and to assert raw facts.
 * Run after migrate + seed:  npx tsx --test --test-concurrency=1 scripts/db-test.ts
 */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { appPool } from '../src/db/pool'
import { openSession, resolvePrincipal, withActor } from '../src/db/withActor'
import * as repo from '../src/portal/repo'
import * as svc from '../src/portal/services'
import { HttpError } from '../src/portal/services'
import { payload, rules as publishedRules } from '../src/portal/config'
import { executeOnce } from '../src/integration/local'
import { fingerprint } from '../src/engine/commercial'
import type { Actor } from '../src/portal/types'

const owner = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const app = new pg.Pool({ connectionString: process.env.PORTAL_DATABASE_URI })
const actors: Record<string, Actor> = {}
const ids: Record<string, string> = {}
async function actor(key: string): Promise<Actor> {
  const sid = await openSession(`dev:${key}`, 3600, app) // M12: a principal resolves only through a live session
  const p = await resolvePrincipal(`dev:${key}`, sid, app)
  assert.ok(p, `persona ${key} seeded`)
  return { principalId: p.principal_id, subject: `dev:${key}`, name: p.display_name, kind: p.kind, roles: p.roles as never, orgIds: p.org_ids, journeyIds: p.journey_ids, preferences: p.preferences }
}
const j = async (org: string, objective: string) => (await owner.query(`SELECT j.id FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id WHERE o.name = $1 AND j.objective_key = $2 ORDER BY j.started_at LIMIT 1`, [org, objective])).rows[0].id as string
/** A fictional journey (copy of the seeded Tailspin retention journey's settings) for fixtures that need a journey of their own. */
const fixtureJourney = async (org: string) => (await owner.query(`INSERT INTO portal.journeys (org_id, objective_key, objective_text, question_set_key, question_set_version, stage, created_by)
  SELECT org_id, objective_key, 'DB test fixture (fictional)', question_set_key, question_set_version, 'approve', created_by FROM portal.journeys WHERE id = $1 AND org_id = $2 RETURNING id`, [ids.theo, org])).rows[0].id as string
const status = async (p: Promise<unknown>) => { try { await p; return 200 } catch (e) { if (e instanceof HttpError) return e.status; throw e } }

before(async () => {
  for (const k of ['priya', 'sam', 'mara', 'theo', 'alex', 'cora', 'pat', 'avery', 'ezra']) actors[k] = await actor(k)
  ids.sam = await j('Contoso Analytics', 'improve-education')
  ids.contosoMig = await j('Contoso Analytics', 'cs-platform')
  ids.mara = await j('Fabrikam Health', 'migrate-platform')
  ids.maraOther = await j('Fabrikam Health', 'reduce-churn')
  ids.theo = await j('Tailspin Software', 'reduce-churn')
  ids.contosoProp = (await owner.query('SELECT id FROM portal.proposals WHERE journey_id = $1', [ids.contosoMig])).rows[0].id
  ids.theoProp = (await owner.query('SELECT id FROM portal.proposals WHERE journey_id = $1', [ids.theo])).rows[0].id
})
// No process.exit() here: exiting in after() cut off the report of each file's LAST test (CI showed 25/26, 7/8, 9/10).
// Closing the pools lets the process end on its own; an unref'd timer only ends a stuck process, keeping the runner's exit code.
after(async () => { await owner.end(); await app.end(); await appPool().end().catch(() => {}); setTimeout(() => process.exit(process.exitCode ?? 0), 5000).unref() })

// ---------------- RLS as the non-privileged role
test('rls: portal_app is not superuser and cannot bypass RLS', async () => {
  const r = (await app.query('SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user')).rows[0]
  assert.deepEqual([r.current_user, r.rolsuper, r.rolbypassrls], ['portal_app', false, false])
})
test('rls: with no scope set, every tenant table returns zero rows', async () => {
  for (const t of ['journeys', 'answers', 'answer_revisions', 'proposals', 'proposal_versions', 'approvals', 'milestones', 'outcomes', 'engagements', 'decision_logs', 'recommendations', 'principals', 'memberships', 'organizations'])
    assert.equal((await app.query(`SELECT count(*)::int AS n FROM portal.${t}`)).rows[0].n, 0, t)
  assert.ok((await owner.query('SELECT count(*)::int AS n FROM portal.journeys')).rows[0].n >= 5, 'owner sees seeded rows')
})
test('rls: a customer sees only their organisation', async () => {
  const js = await withActor({ principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }, (t) => repo.listJourneys(t), app)
  assert.ok(js.length >= 2 && js.every((x) => x.org_name === 'Contoso Analytics'))
})
test('rls: raw SELECT of another org by id returns nothing even with a hand-written query', async () => {
  const n = await withActor({ principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }, async (t) => (await t.query('SELECT count(*)::int AS n FROM portal.answers WHERE journey_id = $1', [ids.theo])).rows[0].n, app)
  assert.equal(n, 0)
})
test('rls: inserting a row for another organisation is rejected (WITH CHECK)', async () => {
  const tailspin = (await owner.query(`SELECT id FROM portal.organizations WHERE name = 'Tailspin Software'`)).rows[0].id
  await assert.rejects(withActor({ principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }, (t) => t.query(`INSERT INTO portal.journeys (org_id, objective_key, question_set_key, question_set_version) VALUES ($1,'x','x',1)`, [tailspin]), app), /row-level security/)
})
test('rls: append-only tables cannot be updated or deleted by the app role', async () => {
  const ctx = { principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }
  await assert.rejects(withActor(ctx, (t) => t.query('UPDATE portal.answer_revisions SET value = $1', ['"x"']), app), /permission denied/)
  await assert.rejects(withActor(ctx, (t) => t.query('DELETE FROM portal.decision_logs'), app), /permission denied/)
  await assert.rejects(withActor(ctx, (t) => t.query('DELETE FROM portal.approvals'), app), /permission denied/)
})
test('rls: the identity resolver returns one principal only, never others, and only through that principal\'s live session', async () => {
  const sid = (await app.query('SELECT portal.open_session($1, 600) AS id', ['dev:sam'])).rows[0].id
  const r = await app.query('SELECT * FROM portal.resolve_principal($1, $2)', ['dev:sam', sid])
  assert.equal(r.rowCount, 1)
  assert.equal((await app.query('SELECT * FROM portal.resolve_principal($1, $2)', ['dev:%', sid])).rowCount, 0)
  assert.equal((await app.query('SELECT * FROM portal.resolve_principal($1, $2)', ['dev:mara', sid])).rowCount, 0, "Sam's session does not resolve Mara")
  // M12: the subject-only resolver of 001 is gone (db/portal/008).
  await assert.rejects(app.query('SELECT * FROM portal.resolve_principal($1)', ['dev:sam']), (e: { code?: string }) => e.code === '42883')
})

// ---------------- resource permissions and IDOR
test('idor: customer requesting another org journey gets not-available and a sanitised audit row', async () => {
  const before = (await owner.query(`SELECT count(*)::int AS n FROM portal.audit_events WHERE result = 'denied' AND resource_id = $1`, [ids.theo])).rows[0].n
  assert.equal(await svc.loadJourney(actors.sam, ids.theo), null)
  const afterN = (await owner.query(`SELECT count(*)::int AS n FROM portal.audit_events WHERE result = 'denied' AND resource_id = $1`, [ids.theo])).rows[0].n
  assert.equal(afterN, before + 1)
  assert.equal(await svc.loadJourney(actors.sam, 'not-a-uuid'), null)
})
test('idor: saving an answer into another org journey is refused (404)', async () => {
  assert.equal(await status(svc.submitAnswer(actors.sam, ids.theo, { qid: 'churn_rate', state: 'answered', value: 1 })), 404)
})
test('partner: sees only the explicitly granted journey, not the rest of the organisation', async () => {
  assert.ok(await svc.loadJourney(actors.pat, ids.mara))
  assert.equal(await svc.loadJourney(actors.pat, ids.maraOther), null)
  const orgs = await withActor({ principalId: actors.pat.principalId, orgIds: actors.pat.orgIds, journeyIds: actors.pat.journeyIds }, (t) => repo.listOrgs(t), app)
  assert.equal(orgs.length, 0)
})
test('consultant: active delegation grants Contoso; expired delegation grants nothing at Tailspin', async () => {
  assert.ok(await svc.loadJourney(actors.cora, ids.sam))
  assert.equal(await svc.loadJourney(actors.cora, ids.theo), null)
})
test('roles alone grant nothing: experience admin and approver cannot read unassigned customers', async () => {
  assert.equal(await svc.loadJourney(actors.ezra, ids.sam), null)
  assert.equal(await svc.loadJourney(actors.avery, ids.mara), null)
})

// ---------------- answer persistence, validation, revisions, transactional consistency
test('answers: saved with incrementing revisions and an append-only history', async () => {
  const r1 = await svc.submitAnswer(actors.sam, ids.sam, { qid: 'completion_rate', state: 'answered', value: 38 })
  const r2 = await svc.submitAnswer(actors.sam, ids.sam, { qid: 'completion_rate', state: 'answered', value: 41 })
  assert.equal(r2.revision, r1.revision + 1)
  const revs = (await owner.query(`SELECT revision, value FROM portal.answer_revisions WHERE journey_id = $1 AND qid = 'completion_rate' ORDER BY revision`, [ids.sam])).rows
  assert.ok(revs.length >= 2); assert.equal(revs.at(-1).value, 41)
  assert.equal(r2.next, 'skilljar_integrations')
})
test('answers: validation failure (out of range) is rejected with 422 and nothing is stored', async () => {
  const before = (await owner.query(`SELECT count(*)::int AS n FROM portal.answer_revisions WHERE journey_id = $1`, [ids.sam])).rows[0].n
  assert.equal(await status(svc.submitAnswer(actors.sam, ids.sam, { qid: 'completion_rate', state: 'answered', value: 140 })), 422)
  assert.equal(await status(svc.submitAnswer(actors.sam, ids.sam, { qid: 'training_today', state: 'answered', value: ['docs'] })), 422) // hidden branch
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM portal.answer_revisions WHERE journey_id = $1`, [ids.sam])).rows[0].n, before)
})
test('answers: the Skilljar answer triggers the configured rule and logs rule id + version', async () => {
  const r = await svc.submitAnswer(actors.sam, ids.sam, { qid: 'lms_status', state: 'answered', value: 'skilljar' })
  assert.equal(r.content?.ruleId, 'skilljar-optimisation-guide'); assert.ok((r.content?.ruleVersion ?? 0) >= 1)
  const log = (await owner.query(`SELECT rule_id, rule_version, outcome FROM portal.decision_logs WHERE journey_id = $1 AND trigger = 'answer_saved' ORDER BY id DESC LIMIT 1`, [ids.sam])).rows[0]
  assert.equal(log.rule_id, 'skilljar-optimisation-guide'); assert.equal(log.outcome, 'selected')
})
test('transactions: an error after writes rolls back the answer, its revision and its event together', async () => {
  const count = async () => (await owner.query(`SELECT (SELECT count(*) FROM portal.answer_revisions WHERE journey_id = $1)::int + (SELECT count(*) FROM portal.journey_events WHERE journey_id = $1)::int AS n`, [ids.sam])).rows[0].n
  const before = await count()
  const jr = (await withActor({ principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }, (t) => repo.getJourney(t, actors.sam, ids.sam), app))!
  await assert.rejects(withActor({ principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }, async (t) => {
    await repo.saveAnswer(t, actors.sam, jr, 'completion_rate', { state: 'answered', value: 1 }, null)
    throw new Error('simulated failure')
  }, app), /simulated failure/)
  assert.equal(await count(), before)
})

// ---------------- approval restrictions
test('approval: the author cannot approve; a customer cannot approve; unassigned approver cannot see it', async () => {
  assert.equal(await status(svc.proposalAction(actors.cora, ids.contosoProp, { action: 'approve', fingerprint: 'a'.repeat(64) })), 403)
  assert.equal(await status(svc.proposalAction(actors.sam, ids.contosoProp, { action: 'approve', fingerprint: 'a'.repeat(64) })), 403)
  const maraProp = (await owner.query('SELECT p.id FROM portal.proposals p JOIN portal.organizations o ON o.id = p.org_id WHERE o.name = $1', ['Fabrikam Health'])).rows[0]?.id
  if (maraProp) assert.equal(await status(svc.proposalAction(actors.avery, maraProp, { action: 'approve' })), 404)
})
test('approval: a stale fingerprint is refused (version changed since review)', async () => {
  assert.equal(await status(svc.proposalAction(actors.avery, ids.contosoProp, { action: 'approve', fingerprint: 'b'.repeat(64) })), 409)
})
test('approval: assigned approver approves the exact version; it becomes immutable', async () => {
  const fp = (await owner.query('SELECT fingerprint FROM portal.proposal_versions WHERE proposal_id = $1 AND version = 1', [ids.contosoProp])).rows[0].fingerprint
  const r = await svc.proposalAction(actors.avery, ids.contosoProp, { action: 'approve', fingerprint: fp, comment: 'DB test approval (fictional)' })
  assert.equal(r.status, 'approved')
  const p = (await owner.query('SELECT status, approved_version FROM portal.proposals WHERE id = $1', [ids.contosoProp])).rows[0]
  assert.deepEqual([p.status, p.approved_version], ['approved', 1])
  // No one, not even the database owner, can change an approved version.
  await assert.rejects(owner.query(`UPDATE portal.proposal_versions SET body = '{}'::jsonb WHERE proposal_id = $1 AND version = 1`, [ids.contosoProp]), /immutable/)
  await assert.rejects(owner.query(`DELETE FROM portal.proposal_versions WHERE proposal_id = $1`, [ids.contosoProp]), /immutable/)
  // The author can no longer revise it; a second approval of the same version is refused.
  assert.equal(await status(svc.proposalAction(actors.cora, ids.contosoProp, { action: 'revise', assumptions: ['changed after approval'] })), 409)
  assert.equal(await status(svc.proposalAction(actors.avery, ids.contosoProp, { action: 'approve', fingerprint: fp })), 409)
})
test('approval: database triggers refuse self-approval and status forgery even with direct SQL', async () => {
  const ctx = { principalId: actors.theo.principalId, orgIds: actors.theo.orgIds, journeyIds: [] }
  const v = (await owner.query('SELECT fingerprint FROM portal.proposal_versions WHERE proposal_id = $1', [ids.theoProp])).rows[0]
  const tail = (await owner.query(`SELECT id FROM portal.organizations WHERE name = 'Tailspin Software'`)).rows[0].id
  await assert.rejects(withActor(ctx, (t) => t.query(`INSERT INTO portal.approvals (proposal_id, version, org_id, decision, approver, fingerprint) VALUES ($1,1,$2,'approved',$3,$4)`, [ids.theoProp, tail, actors.theo.principalId, v.fingerprint]), app), /own version|not assigned|acting principal/)
  // M12 (F14, proposals_one_live): the seeded journey already has its live proposal, so the forged draft gets a fixture journey of its own.
  const fj = await fixtureJourney(tail)
  const draftId = (await owner.query(`INSERT INTO portal.proposals (journey_id, org_id, status, created_by) VALUES ($1,$2,'draft',$3) RETURNING id`, [fj, tail, actors.theo.principalId])).rows[0].id
  await assert.rejects(withActor(ctx, (t) => t.query(`UPDATE portal.proposals SET status = 'approved', approved_version = 1 WHERE id = $1`, [draftId]), app), /authorised approval/)
  await owner.query('DELETE FROM portal.journeys WHERE id = $1', [fj]) // cascades to the proposal
})

test('review outcomes: decline needs a comment and a review row; declined and withdrawn proposals are terminal (migration 004)', async () => {
  const tail = (await owner.query(`SELECT id FROM portal.organizations WHERE name = 'Tailspin Software'`)).rows[0].id
  const fixtures: string[] = []
  const mk = async () => {
    // M12 (F14, proposals_one_live): one live proposal per journey, so each fixture proposal gets a fixture journey.
    const fj = await fixtureJourney(tail); fixtures.push(fj)
    const id = (await owner.query(`INSERT INTO portal.proposals (journey_id, org_id, status, created_by) VALUES ($1,$2,'in_review',$3) RETURNING id`, [fj, tail, actors.theo.principalId])).rows[0].id
    const body = { objective: 'DB test (fictional)', n: id }
    await owner.query('INSERT INTO portal.proposal_versions (proposal_id, version, org_id, body, fingerprint, created_by) VALUES ($1,1,$2,$3,$4,$5)', [id, tail, body, fingerprint(body), actors.theo.principalId])
    return { id, fp: fingerprint(body) }
  }
  const a = await mk(), b = await mk()
  assert.equal(await status(svc.proposalAction(actors.avery, a.id, { action: 'reject', fingerprint: a.fp })), 422, 'a decline without a comment is refused')
  assert.equal(await status(svc.proposalAction(actors.theo, a.id, { action: 'reject', fingerprint: a.fp, comment: 'author declining own proposal' })), 403, 'only an assigned approver can decline')
  const r = await svc.proposalAction(actors.avery, a.id, { action: 'reject', fingerprint: a.fp, comment: 'Out of scope (DB test, fictional)' })
  assert.equal(r.status, 'rejected')
  assert.equal((await owner.query(`SELECT decision FROM portal.approvals WHERE proposal_id = $1`, [a.id])).rows[0].decision, 'rejected')
  assert.equal(await status(svc.proposalAction(actors.theo, a.id, { action: 'submit' })), 409, 'a declined proposal cannot be resubmitted')
  await assert.rejects(owner.query(`UPDATE portal.proposals SET status = 'draft' WHERE id = $1`, [a.id]), /cannot change any more/)
  const ctx = { principalId: actors.theo.principalId, orgIds: actors.theo.orgIds, journeyIds: [] }
  await assert.rejects(withActor(ctx, (t) => t.query(`UPDATE portal.proposals SET status = 'rejected' WHERE id = $1`, [b.id]), app), /review record/, 'status forgery to rejected without a review row')
  await assert.rejects(withActor(ctx, (t) => t.query(`UPDATE portal.proposals SET status = 'changes_requested' WHERE id = $1`, [b.id]), app), /review record/, 'status forgery to changes_requested without a review row')
  assert.equal((await svc.proposalAction(actors.theo, b.id, { action: 'withdraw' })).status, 'withdrawn')
  await assert.rejects(owner.query(`UPDATE portal.proposals SET status = 'in_review' WHERE id = $1`, [b.id]), /cannot change any more/)
  await owner.query('DELETE FROM portal.proposals WHERE id = ANY($1::uuid[])', [[a.id, b.id]])
  await owner.query('DELETE FROM portal.journeys WHERE id = ANY($1::uuid[])', [fixtures])
  await owner.query(`UPDATE portal.journeys SET stage = 'deliver' WHERE id = $1`, [ids.theo]) // as before M12: the seeded journey ends in deliver
})

// ---------------- rule versioning, engagements, idempotency
test('rule versioning: publishing increments ruleVersion; drafts keep the published number', async () => {
  const p = await payload()
  const doc: any = (await p.find({ collection: 'personalization-rules', where: { ruleId: { equals: 'outcome-evidence' } }, overrideAccess: true, limit: 1 })).docs[0]
  const v0 = doc.ruleVersion
  await p.update({ collection: 'personalization-rules', id: doc.id, data: { priority: 51, _status: 'draft' } as never, draft: true, overrideAccess: true })
  assert.equal((await publishedRules()).find((r) => r.ruleId === 'outcome-evidence')!.version, v0)
  await p.update({ collection: 'personalization-rules', id: doc.id, data: { priority: 51, _status: 'published' } as never, overrideAccess: true })
  const r = (await publishedRules()).find((x) => x.ruleId === 'outcome-evidence')!
  assert.equal(r.version, v0 + 1); assert.equal(r.priority, 51)
})
test('engagements: duplicate notifications are prevented by the dedupe key', async () => {
  const ctx = { principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }
  const e = { orgId: actors.sam.orgIds[0], journeyId: ids.sam, recipient: actors.sam.principalId, channel: 'portal' as const, templateKey: 't', purpose: 'transactional' as const, status: 'delivered' as const, dedupeKey: `db-test:${Date.now()}` }
  assert.equal(await withActor(ctx, (t) => repo.engage(t, e), app), true)
  assert.equal(await withActor(ctx, (t) => repo.engage(t, e), app), false)
})
test('engagements: reminder sweep previews email only for an opted-in contact, then suppresses repeats', async () => {
  await owner.query(`UPDATE portal.journeys SET updated_at = now() - interval '4 days' WHERE id = $1`, [ids.sam])
  const first = await svc.sweepReminders(actors.cora)
  assert.equal(first.find((x) => x.journeyId === ids.sam)?.status, 'previewed')
  const second = await svc.sweepReminders(actors.cora)
  assert.notEqual(second.find((x) => x.journeyId === ids.sam)?.status, 'previewed')
  const sent = (await owner.query(`SELECT status, channel FROM portal.engagements WHERE journey_id = $1 AND template_key = 'resume-reminder'`, [ids.sam])).rows
  assert.equal(sent.length, 1); assert.deepEqual([sent[0].status, sent[0].channel], ['previewed', 'email'])
})
test('workflow: a repeated execution with the same idempotency key does nothing twice', async () => {
  const ctx = { principalId: actors.sam.principalId, orgIds: actors.sam.orgIds, journeyIds: [] }
  const actx = { orgId: actors.sam.orgIds[0], orgKind: 'customer', journeyId: ids.sam, objectiveKey: 'improve-education', answers: {} }
  let runs = 0
  const key = `db-test-wf:${Date.now()}`
  const a = await withActor(ctx, (t) => executeOnce(t, actx, 'wf:test', key, async () => { runs++; return {} }), app)
  const b = await withActor(ctx, (t) => executeOnce(t, actx, 'wf:test', key, async () => { runs++; return {} }), app)
  assert.equal(runs, 1); assert.equal(a.duplicate, false); assert.equal(b.duplicate, true)
})
test('pilot metrics: computed from timestamps only (no assumed baselines)', async () => {
  const m = await withActor({ principalId: actors.cora.principalId, orgIds: actors.cora.orgIds, journeyIds: [] }, (t) => repo.pilotMetrics(t), app)
  assert.ok(m.journeys >= 2); assert.ok('avg_discovery_minutes' in m)
})

test('pool: the portal_app pool bounds statements and idle transactions (15 s); a runaway query is cancelled', async () => {
  const c = await appPool().connect()
  try {
    const st = (await c.query('SHOW statement_timeout')).rows[0].statement_timeout
    const it = (await c.query('SHOW idle_in_transaction_session_timeout')).rows[0].idle_in_transaction_session_timeout
    assert.equal(st, '15s'); assert.equal(it, '15s')
    await assert.rejects(c.query('SELECT pg_sleep(16)'), /statement timeout/i)
  } finally { c.release() }
})
