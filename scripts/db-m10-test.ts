/**
 * M10 database and integration tests, as the non-privileged role portal_app (PORTAL_DATABASE_URI), after migrate + seed.
 * Engagement selection and impressions, interaction forgery refused across tenants, multichannel help routing (consent,
 * preferences, authorisation, suppression, dedupe), consented behavioural events both ways, and the tenant-safe evidence view.
 * Run: npx tsx --test --test-concurrency=1 scripts/db-m10-test.ts
 */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { appPool } from '../src/db/pool'
import { openSession, resolvePrincipal } from '../src/db/withActor'
import * as svc from '../src/portal/services'
import * as eng from '../src/portal/engagement'
import { HttpError } from '../src/portal/services'
import { encodeConsent, PORTAL_COOKIE_POLICY } from '../src/lib/consent'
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
const consent = (performance: boolean) => encodeConsent({ pol: PORTAL_COOKIE_POLICY.pol, ver: PORTAL_COOKIE_POLICY.ver, at: new Date().toISOString(), choices: { functional: false, performance, targeting: false } })

before(async () => {
  for (const k of ['priya', 'sam', 'mara', 'theo', 'alex', 'cora', 'pat', 'avery', 'ezra']) actors[k] = await actor(k)
  ids.sam = await j('Contoso Analytics', 'improve-education')
  ids.theo = await j('Tailspin Software', 'reduce-churn')
  ids.mara = await j('Fabrikam Health', 'migrate-platform')
})
// No process.exit() here: exiting in after() cut off the report of each file's LAST test (CI showed 25/26, 7/8, 9/10).
// Closing the pools lets the process end on its own; an unref'd timer only ends a stuck process, keeping the runner's exit code.
after(async () => { await owner.end(); await appPool().end().catch(() => {}); setTimeout(() => process.exit(process.exitCode ?? 0), 5000).unref() })

test('engagement: each persona overview selects in-app engagements by rule and records one impression per shown engagement with its correlation id', async () => {
  const before = (await owner.query(`SELECT count(*)::int n FROM portal.journey_events WHERE event = 'engagement_impression' AND actor = $1`, [actors.sam.principalId])).rows[0].n
  const o = await svc.overview(actors.sam)
  assert.equal(o.experience?.persona, 'customer')
  assert.ok(o.engagements.length >= 1, 'at least one engagement for the customer')
  for (const e of o.engagements) {
    const d = (await owner.query('SELECT rule_id, rule_version, outcome FROM portal.decision_logs WHERE correlation_id = $1', [e.correlationId])).rows[0]
    assert.equal(d.rule_id, e.ruleId); assert.equal(d.rule_version, e.ruleVersion); assert.equal(d.outcome, 'selected')
  }
  const afterN = (await owner.query(`SELECT count(*)::int n FROM portal.journey_events WHERE event = 'engagement_impression' AND actor = $1`, [actors.sam.principalId])).rows[0].n
  assert.equal(afterN - before, o.engagements.length)
  const personas = await Promise.all(['priya', 'alex', 'cora', 'pat', 'avery'].map((k) => svc.overview(actors[k])))
  assert.deepEqual(personas.map((p) => p.experience?.persona), ['prospect', 'gainsight_ae', 'consultant', 'partner', 'approver'])
  const cards = personas.map((p) => p.engagements.find((e) => e.placement === 'card')?.ruleId ?? null)
  assert.deepEqual(cards, ['card-prospect-academy', 'card-ae-pathway', 'card-consultant-sweep', 'card-partner-scope', 'card-approver-checks'])
})

test('engagement: dismissal suppresses the engagement for that person only; another person still sees it', async () => {
  const o = await svc.overview(actors.alex)
  const card = o.engagements.find((e) => e.placement === 'card')!
  assert.equal((await eng.recordInteraction(actors.alex, { kind: 'dismissed', correlationId: card.correlationId, ruleId: card.ruleId })).recorded, true)
  assert.equal((await eng.recordInteraction(actors.alex, { kind: 'dismissed', correlationId: card.correlationId, ruleId: card.ruleId })).recorded, false, 'idempotent per correlation id')
  const cardLogs = async () => (await owner.query(`SELECT count(*)::int n FROM portal.decision_logs WHERE actor = $1 AND reason->>'slot' = 'card'`, [actors.alex.principalId])).rows[0].n
  const n0 = await cardLogs()
  const again = await svc.overview(actors.alex)
  assert.equal(again.engagements.find((e) => e.placement === 'card'), undefined, 'suppressed after dismissal')
  assert.equal(await cardLogs(), n0, 'a default outcome in an engagement slot is not logged as noise')
  const ev = (await owner.query(`SELECT data FROM portal.journey_events WHERE actor = $1 AND event = 'engagement_dismissed' ORDER BY id DESC LIMIT 1`, [actors.alex.principalId])).rows[0]
  assert.equal(ev.data.correlationId, card.correlationId); assert.equal(ev.data.ruleId, card.ruleId)
})

test('engagement: interactions cannot be forged for another person or tenant (404), and need a real correlation id', async () => {
  const o = await svc.overview(actors.theo)
  const e = o.engagements[0]
  assert.ok(e, 'theo sees an engagement')
  assert.equal(await status(eng.recordInteraction(actors.sam, { kind: 'clicked', correlationId: e.correlationId, ruleId: e.ruleId })), 404)
  assert.equal(await status(eng.recordInteraction(actors.theo, { kind: 'clicked', correlationId: e.correlationId, ruleId: 'some-other-rule' })), 404)
  assert.equal(await status(eng.recordInteraction(actors.theo, { kind: 'clicked', correlationId: '00000000-0000-4000-8000-000000000000', ruleId: e.ruleId })), 404)
  assert.equal(await status(eng.recordInteraction(actors.theo, { kind: 'clicked', correlationId: e.correlationId, ruleId: e.ruleId })), 200)
})

test('multichannel: a customer help request delivers portal + in-app to the customer and internal to the delegated consultant; email suppressed without consent; AE suppressed (no routing); repeat deduped', async () => {
  await svc.setPreferences(actors.sam, { serviceEmail: false }) // seeded opted in for the reminder sweep; this test needs it off
  actors.sam = await actor('sam')
  const r = await eng.requestHelp(actors.sam, ids.sam, { note: 'Fictional test note' })
  assert.equal(r.ruleId, 'help-request-route')
  const st = (ch: string, who: string | null) => r.deliveries.find((d) => d.channel === ch && d.recipient === who)?.status
  assert.equal(st('portal', 'self'), 'delivered'); assert.equal(st('in_app', 'self'), 'delivered'); assert.equal(st('internal', 'consultant'), 'delivered')
  assert.equal(st('email', 'self'), 'suppressed'); assert.equal(st('internal', null), 'suppressed')
  const coraGot = (await owner.query(`SELECT count(*)::int n FROM portal.engagements WHERE recipient = $1 AND template_key = 'help-requested-consultant' AND journey_id = $2`, [actors.cora.principalId, ids.sam])).rows[0].n
  assert.equal(coraGot, 1)
  const again = await eng.requestHelp(actors.sam, ids.sam, {})
  assert.ok(again.deliveries.filter((d) => d.status !== 'suppressed').every((d) => d.status === 'duplicate_suppressed'), 'same day: every delivery is deduped')
  assert.equal((await owner.query(`SELECT count(*)::int n FROM portal.engagements WHERE recipient = $1 AND template_key = 'help-requested-consultant' AND journey_id = $2`, [actors.cora.principalId, ids.sam])).rows[0].n, 1, 'consultant notified once')
})

test('multichannel: with the service-email preference on, the email is a preview (never sent); a prospect with no delegated consultant gets the internal notice suppressed with a reason', async () => {
  await svc.setPreferences(actors.theo, { serviceEmail: true })
  const theo = await actor('theo')
  const r = await eng.requestHelp(theo, ids.theo, {})
  assert.equal(r.deliveries.find((d) => d.channel === 'email')?.status, 'previewed')
  await svc.setPreferences(actors.theo, { serviceEmail: false })
  const { id: pj } = await svc.startJourney(actors.priya, { objectiveKey: 'improve-education' })
  const p = await eng.requestHelp(actors.priya, pj, {})
  const internal = p.deliveries.filter((d) => d.channel === 'internal')
  assert.ok(internal.length >= 1 && internal.every((d) => d.status === 'suppressed' && d.recipient === null && /no authorised recipient/.test(d.reason)), 'no delegated consultant for the prospect: suppressed, with the reason recorded')
  assert.equal(p.deliveries.find((d) => d.channel === 'portal')?.status, 'delivered')
})

test('multichannel: authorisation: partner, approver and other-tenant customers cannot request help; unknown journey is 404', async () => {
  assert.equal(await status(eng.requestHelp(actors.pat, ids.mara, {})), 403)
  assert.equal(await status(eng.requestHelp(actors.avery, ids.sam, {})), 403)
  assert.equal(await status(eng.requestHelp(actors.mara, ids.sam, {})), 404)
  assert.equal(await status(eng.requestHelp(actors.sam, '00000000-0000-4000-8000-000000000000', {})), 404)
})

test('website events: without performance consent nothing is stored or used; with it the event is stored and drives the consented rule', async () => {
  const count = async () => (await owner.query(`SELECT count(*)::int n FROM portal.journey_events WHERE actor = $1 AND event LIKE 'web:%'`, [actors.mara.principalId])).rows[0].n
  const n0 = await count()
  assert.deepEqual(await eng.trackEvent(actors.mara, undefined, { event: 'page_view', assetKey: 'objective_migrate-platform' }), { collected: false, reason: 'no performance consent' })
  assert.deepEqual(await eng.trackEvent(actors.mara, consent(false), { event: 'page_view', assetKey: 'objective_migrate-platform' }), { collected: false, reason: 'no performance consent' })
  assert.equal(await count(), n0, 'nothing stored without consent')
  assert.deepEqual(await eng.trackEvent(actors.mara, consent(true), { event: 'page_view', assetKey: 'objective_migrate-platform', path: '/explore/migrate-platform?email=x@example.test' }), { collected: true })
  assert.equal(await count(), n0 + 1)
  const row = (await owner.query(`SELECT data FROM portal.journey_events WHERE actor = $1 AND event = 'web:page_view' ORDER BY id DESC LIMIT 1`, [actors.mara.principalId])).rows[0]
  assert.equal(row.data.path, '/explore/migrate-platform', 'query string dropped (same rule as the site)')
  assert.equal(await status(eng.trackEvent(actors.mara, consent(true), { event: 'proposal_approved', assetKey: 'x' })), 400, 'journey event names cannot be injected')
  const withC = await svc.overview(actors.mara, { consentPerformance: true })
  assert.equal(withC.engagements.find((e) => e.placement === 'card')?.ruleId, 'web-migration-interest')
  const without = await svc.overview(actors.mara, { consentPerformance: false })
  assert.notEqual(without.engagements.find((e) => e.placement === 'card')?.ruleId, 'web-migration-interest', 'stored events are ignored once consent is withdrawn')
  assert.deepEqual(without.behaviour.recentAssets, [])
  const feed = withC.events.map((e) => e.event)
  assert.ok(!feed.some((e) => e.startsWith('web:') || e.startsWith('engagement_')), 'behavioural and engagement events never appear in the activity feed')
})

test('evidence: tenant-safe by RLS: consultant sees only delegated organisations, admin only own simulations, customers refused', async () => {
  const c = await eng.evidence(actors.cora, { days: 30 })
  const orgs = new Set(c.rows.map((r) => r.org_name).filter(Boolean))
  assert.ok(orgs.size >= 1 && [...orgs].every((o) => o === 'Contoso Analytics'), `consultant orgs: ${[...orgs].join(', ')}`)
  const a = await eng.evidence(actors.avery, { days: 30 })
  // The approver's scope is every organisation it is assigned to (seed: Contoso, Northwind and Tailspin). Checked against the
  // memberships themselves, so the assertion follows the seed instead of a hand-kept list (it was stale and went unreported).
  const averyOrgs = (await owner.query(`SELECT o.name FROM portal.organizations o WHERE o.id = ANY($1::uuid[])`, [actors.avery.orgIds])).rows.map((r) => r.name as string)
  assert.ok(averyOrgs.length >= 1 && !averyOrgs.includes('Fabrikam Health'), `approver scope: ${averyOrgs.join(', ')}`)
  const seen = [...new Set(a.rows.map((r) => r.org_name).filter(Boolean))] as string[]
  assert.ok(seen.every((o) => averyOrgs.includes(o)), `approver evidence orgs ${seen.join(', ')} outside scope ${averyOrgs.join(', ')}`)
  const z = await eng.evidence(actors.ezra, { days: 30 })
  assert.ok(z.rows.every((r) => r.journey_id === null && r.org_name === null), 'administrator: organisation-less rows only')
  for (const k of ['sam', 'priya', 'pat']) assert.equal(await status(eng.evidence(actors[k], {})), 403)
  const f = await eng.evidence(actors.cora, { ruleId: 'help-request-route', days: 30 })
  assert.ok(f.rows.length >= 1 && f.rows.every((r) => r.rule_id === 'help-request-route'), 'rule filter')
  assert.ok(c.deliveries.every((d) => d.channel), 'deliveries listed under the same scope')
})
