/**
 * Idempotent demo seed. Payload configuration: upsert by key (published). Portal data: the fictional demo
 * organisations and personas are deleted and recreated. Runs as the database OWNER (setup), never as portal_app.
 * All people and organisations are fictional; emails use example.test.
 */
import pg from 'pg'
import { getPayload } from 'payload'
import config from '../payload.config'
import { CONTENT, DRAFT_RULES, ENGAGEMENT_TEMPLATES, JOURNEY_TEMPLATES, M10_RULES, OBJECTIVES, PACKAGES, PATHWAYS, QUESTION_SETS, RULES } from './config-data'
import { buildRoadmap, type Pathway } from '../engine/recommend'
import { fingerprint, priceDraft, type Package } from '../engine/commercial'

const payload = await getPayload({ config })
type Where = Record<string, unknown>
async function upsert(collection: string, where: Where, data: Record<string, unknown>, status: 'published' | 'draft' = 'published', onlyCreate = false) {
  const found = await payload.find({ collection: collection as never, where: where as never, limit: 1, draft: true, overrideAccess: true })
  const doc = found.docs[0] as { id: number } | undefined
  if (doc && onlyCreate) return doc
  if (doc) return payload.update({ collection: collection as never, id: doc.id, data: { ...data, _status: status } as never, overrideAccess: true, draft: status === 'draft' })
  return payload.create({ collection: collection as never, data: { ...data, _status: status } as never, overrideAccess: true, draft: status === 'draft' })
}
for (const d of QUESTION_SETS) await upsert('question-sets', { and: [{ key: { equals: d.key } }, { version: { equals: d.version } }] }, d)
for (const d of JOURNEY_TEMPLATES) await upsert('journey-templates', { key: { equals: d.key } }, d)
for (const d of OBJECTIVES) await upsert('objectives', { key: { equals: d.key } }, d)
for (const d of PATHWAYS) await upsert('pathways', { key: { equals: d.key } }, d)
for (const d of PACKAGES) await upsert('packages', { key: { equals: d.key } }, d)
for (const d of CONTENT) await upsert('content-variants', { key: { equals: d.key } }, d)
for (const d of ENGAGEMENT_TEMPLATES) await upsert('engagement-templates', { key: { equals: d.key } }, d)
// Rules: create once (admins own them after that; re-seeding never overwrites an admin's published change)
for (const d of [...RULES, ...M10_RULES]) await upsert('personalization-rules', { ruleId: { equals: d.ruleId } }, { ...d, lifecycle: 'active', owner: 'Experience team (demo)' }, 'published', true)
for (const d of DRAFT_RULES) await upsert('personalization-rules', { ruleId: { equals: d.ruleId } }, { ...d, lifecycle: 'active', owner: 'Experience team (demo)' }, 'draft', true)

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'ezra.quinn@example.test'
const adminPw = process.env.SEED_ADMIN_PASSWORD
if (adminPw) {
  const u = await payload.find({ collection: 'users', where: { email: { equals: adminEmail } }, limit: 1, overrideAccess: true })
  if (!u.docs.length) await payload.create({ collection: 'users', data: { email: adminEmail, password: adminPw, roles: ['experience_admin'] } as never, overrideAccess: true, context: { seedAdmin: true } })
}

// ---------------- portal demo data (fictional) ----------------
const db = new pg.Client({ connectionString: process.env.DATABASE_URI })
await db.connect()
await db.query('BEGIN')
// Re-seeding must remove demo proposal versions, including APPROVED ones, which the immutability trigger forbids
// (CI run 52790259240 failed here on the second seed). Only the schema owner can toggle the trigger, and only inside
// this transaction, for demo organisations; portal_app (the application role) can never do this.
await db.query(`DELETE FROM portal.approvals WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo)`) // FK to proposal_versions (run 52791448904)
await db.query('ALTER TABLE portal.proposal_versions DISABLE TRIGGER proposal_versions_immutable')
await db.query(`DELETE FROM portal.proposal_versions WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo)`)
await db.query('ALTER TABLE portal.proposal_versions ENABLE TRIGGER proposal_versions_immutable')
await db.query(`DELETE FROM portal.journeys WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo)`)
await db.query(`DELETE FROM portal.engagements WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo)`)
// Rows that outlive their journey (decision logs with no journey, e.g. simulations and first visits; grants) and
// still point at demo organisations or dev principals; without this a re-seed hits their foreign keys.
await db.query(`DELETE FROM portal.decision_logs WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo) OR actor IN (SELECT id FROM portal.principals WHERE subject LIKE 'dev:%')`)
// M10: journey-less events (consented web:* events, engagement impressions on an overview without a focus journey).
await db.query(`DELETE FROM portal.journey_events WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo) OR actor IN (SELECT id FROM portal.principals WHERE subject LIKE 'dev:%')`)
await db.query(`DELETE FROM portal.journey_grants WHERE org_id IN (SELECT id FROM portal.organizations WHERE is_demo)`)
await db.query(`DELETE FROM portal.engagements WHERE recipient IN (SELECT id FROM portal.principals WHERE subject LIKE 'dev:%')`)
await db.query(`DELETE FROM portal.organizations WHERE is_demo`)
await db.query(`DELETE FROM portal.principals WHERE subject LIKE 'dev:%'`)
const org = async (name: string, kind: string, crm: string) => (await db.query('INSERT INTO portal.organizations (name, kind, crm_id, external_source, is_demo) VALUES ($1,$2,$3,$4,true) RETURNING id', [name, kind, crm, 'demo'])).rows[0].id as string
const northwind = await org('Northwind Learning', 'prospect', 'DEMO-001')
const contoso = await org('Contoso Analytics', 'customer', 'DEMO-002')
const fabrikam = await org('Fabrikam Health', 'customer', 'DEMO-003')
const tailspin = await org('Tailspin Software', 'customer', 'DEMO-004')
const aeDesk = await org('Gainsight AE desk', 'internal', 'DEMO-005')
const person = async (key: string, name: string, kind: string, roles: string[], prefs: Record<string, unknown> = { serviceEmail: false }) =>
  (await db.query('INSERT INTO portal.principals (subject, display_name, email, kind, roles, preferences) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [`dev:${key}`, name, `${key}@example.test`, kind, roles, prefs])).rows[0].id as string
const priya = await person('priya', 'Priya Nair', 'external', ['prospect'])
const sam = await person('sam', 'Sam Okafor', 'external', ['customer'], { serviceEmail: true })
const mara = await person('mara', 'Mara Lindqvist', 'external', ['customer'])
const theo = await person('theo', 'Theo Brandt', 'external', ['customer'])
const alex = await person('alex', 'Alex Romero', 'internal', ['gainsight_ae'])
const cora = await person('cora', 'Cora Diaz', 'internal', ['consultant'])
const pat = await person('pat', 'Pat Mensah', 'external', ['partner'])
const avery = await person('avery', 'Avery Chen', 'internal', ['approver'])
await person('ezra', 'Ezra Quinn', 'internal', ['experience_admin'])
const member = (p: string, o: string, rel: string, expires: Date | null = null) =>
  db.query('INSERT INTO portal.memberships (principal_id, org_id, relation, granted_by, expires_at) VALUES ($1,$2,$3,$4,$5)', [p, o, rel, 'seed', expires])
const days = (n: number) => new Date(Date.now() + n * 86400000)
const ymd = (n: number) => days(n).toISOString().slice(0, 10)
await member(priya, northwind, 'admin'); await member(sam, contoso, 'admin'); await member(mara, fabrikam, 'admin'); await member(theo, tailspin, 'admin'); await member(alex, aeDesk, 'ae_desk')
await member(cora, contoso, 'delegate', days(30))
await member(cora, tailspin, 'delegate', days(-1)) // EXPIRED delegation: must grant nothing
for (const o of [contoso, northwind, tailspin]) await member(avery, o, 'approver')

const journey = async (orgId: string, by: string, objective: string, qs: string, stage: string, startedDaysAgo: number, currentQid: string | null, text: string | null = null) =>
  (await db.query(`INSERT INTO portal.journeys (org_id, objective_key, objective_text, question_set_key, question_set_version, stage, current_qid, created_by, started_at, updated_at, discovery_completed_at)
    VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,$8,$9) RETURNING id`, [orgId, objective, text, qs, stage, currentQid, by, days(-startedDaysAgo), stage === 'discover' ? null : days(-startedDaysAgo + 1)])).rows[0].id as string
const answer = async (j: string, o: string, by: string, qid: string, value: unknown, state = 'answered') => {
  await db.query('INSERT INTO portal.answers (journey_id, org_id, qid, state, value, updated_by) VALUES ($1,$2,$3,$4,$5,$6)', [j, o, qid, state, JSON.stringify(value), by])
  await db.query('INSERT INTO portal.answer_revisions (journey_id, org_id, qid, revision, state, value, question_set_version, changed_by) VALUES ($1,$2,$3,1,$4,$5,1,$6)', [j, o, qid, state, JSON.stringify(value), by])
}
const ev = (o: string, j: string, e: string, by: string, at: Date, data = {}) => db.query('INSERT INTO portal.journey_events (org_id, journey_id, event, actor, data, at) VALUES ($1,$2,$3,$4,$5,$6)', [o, j, e, by, data, at])
const recBody = (p: Pathway) => ({ source: 'seeded-deterministic', title: p.title, why: p.why, confidence: 'confident', alternatives: [], prerequisites: p.prerequisites, dependencies: p.dependencies, risks: p.risks, benefits: p.benefits, nextSteps: p.nextSteps, unresolved: [], explanation: [`${p.key}: conditions met`] })
const pkgOf = (k: string) => PACKAGES.find((p) => p.key === k) as unknown as Package
const pathwayOf = (k: string) => PATHWAYS.find((p) => p.key === k) as unknown as Pathway

// Scenario 2: Sam (Contoso), unfinished Skilljar assessment, 3 days old → "Continue assessment"
const jSam = await journey(contoso, sam, 'improve-education', 'education', 'discover', 3, 'completion_rate', 'Get more customers through our Skilljar onboarding path')
await answer(jSam, contoso, sam, 'lms_status', 'skilljar'); await answer(jSam, contoso, sam, 'skilljar_issue', ['completion', 'cs_data'])
await ev(contoso, jSam, 'journey_started', sam, days(-3)); await ev(contoso, jSam, 'answer_saved', sam, days(-3), { qid: 'lms_status' })

// Scenario 7: a Contoso proposal authored by consultant Cora, in review for approver Avery
const jC2 = await journey(contoso, cora, 'cs-platform', 'cs-migration', 'approve', 9, null, 'Move CS work out of Salesforce custom objects into Gainsight CS')
for (const [qid, v] of [['current_platform', 'crm_custom'], ['destination', 'gainsight'], ['data_objects', ['accounts', 'contacts', 'health_history']], ['history_years', 3], ['workflow_complexity', 'moderate'], ['integrations', ['salesforce', 'zendesk']], ['migration_readiness', 'partial'], ['success_metric', 'admin_hours'], ['baseline', 9], ['target', 4], ['target_date', ymd(90)]] as [string, unknown][]) await answer(jC2, contoso, cora, qid, v)
const pw = pathwayOf('cs-migration-gainsight')
const rec = (await db.query('INSERT INTO portal.recommendations (journey_id, org_id, pathway_key, body, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [jC2, contoso, pw.key, recBody(pw), cora])).rows[0].id
const rm = buildRoadmap(pw, days(14))
await db.query('INSERT INTO portal.roadmaps (journey_id, org_id, recommendation_id, body) VALUES ($1,$2,$3,$4)', [jC2, contoso, rec, rm])
const body = { objective: 'Move CS work out of Salesforce custom objects into Gainsight CS', pathway: pw.title, scope: ['Accounts, contacts and three years of health history', 'Rebuild of moderate automation (10 to 50 rules)'], activities: rm.stages.map((s) => `${s.stage}: ${s.milestones.join('; ')}`), assumptions: ['Data owner time allocated from week 2', 'Salesforce stays the system of record for accounts'], exclusions: ['Zendesk integration rebuild', 'Licence procurement'], timeline: { start: rm.stages[0].start, end: rm.stages.at(-1)!.end, totalEffortDays: rm.totalEffortDays }, pricing: priceDraft(pkgOf('pkg-cs-migration')) }
const prop = (await db.query(`INSERT INTO portal.proposals (journey_id, org_id, status, current_version, created_by, created_at) VALUES ($1,$2,'in_review',1,$3,$4) RETURNING id`, [jC2, contoso, cora, days(-2)])).rows[0].id
await db.query('INSERT INTO portal.proposal_versions (proposal_id, version, org_id, body, fingerprint, created_by) VALUES ($1,1,$2,$3,$4,$5)', [prop, contoso, body, fingerprint(body), cora])
await db.query(`INSERT INTO portal.engagements (org_id, journey_id, recipient, channel, template_key, rule_id, rule_version, purpose, status, subject, body, dedupe_key) VALUES ($1,$2,$3,'internal','approver-review','proposal-review-notify',1,'transactional','delivered',$4,$5,$6)`,
  [contoso, jC2, avery, 'Draft proposal ready for review: Implement or optimise Gainsight CS', 'Avery Chen, version 1 of a draft proposal is waiting for commercial review.', `proposal-review-notify:${prop}:1:${avery}`])

// Scenario 3: Mara (Fabrikam), migration discovery started; partner Pat granted on THIS journey only
const jMara = await journey(fabrikam, mara, 'migrate-platform', 'cs-migration', 'discover', 1, 'destination', 'Replace ChurnZero before the renewal date')
await answer(jMara, fabrikam, mara, 'current_platform', 'churnzero')
await db.query('INSERT INTO portal.journey_grants (principal_id, journey_id, org_id, granted_by) VALUES ($1,$2,$3,$4)', [pat, jMara, fabrikam, 'seed'])
await journey(fabrikam, mara, 'reduce-churn', 'retention', 'discover', 1, 'churn_rate') // NOT granted to Pat

// Scenario 4: Theo (Tailspin), retention journey in delivery with milestones and a demo outcome
const jTheo = await journey(tailspin, theo, 'reduce-churn', 'retention', 'deliver', 40, null, 'Reduce churn in the mid-market segment')
for (const [qid, v] of [['churn_rate', 14], ['segments', ['mid_market']], ['visibility', 'spreadsheets'], ['adoption_signals', ['usage', 'tickets']], ['evidence_readiness', 'partial'], ['improvement', ['alerts', 'playbooks']], ['success_metric', 'grr_pct'], ['baseline', 86], ['target', 91]] as [string, unknown][]) await answer(jTheo, tailspin, theo, qid, v)
const pwT = pathwayOf('retention-health')
const recT = (await db.query('INSERT INTO portal.recommendations (journey_id, org_id, pathway_key, body, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [jTheo, tailspin, pwT.key, recBody(pwT), theo])).rows[0].id
const rmT = buildRoadmap(pwT, days(-30))
await db.query('INSERT INTO portal.roadmaps (journey_id, org_id, recommendation_id, body) VALUES ($1,$2,$3,$4)', [jTheo, tailspin, recT, rmT])
const bodyT = { objective: 'Reduce churn in the mid-market segment', pathway: pwT.title, scope: ['Health score for the mid-market segment', 'Risk plays for CSMs'], activities: rmT.stages.map((s) => `${s.stage}: ${s.milestones.join('; ')}`), assumptions: ['Usage events available from the warehouse'], exclusions: ['Enterprise segment'], timeline: { start: rmT.stages[0].start, end: rmT.stages.at(-1)!.end, totalEffortDays: rmT.totalEffortDays }, pricing: priceDraft(pkgOf('pkg-health-scoring')) }
const propT = (await db.query(`INSERT INTO portal.proposals (journey_id, org_id, status, current_version, created_by, created_at) VALUES ($1,$2,'in_review',1,$3,$4) RETURNING id`, [jTheo, tailspin, theo, days(-35)])).rows[0].id
await db.query('INSERT INTO portal.proposal_versions (proposal_id, version, org_id, body, fingerprint, created_by) VALUES ($1,1,$2,$3,$4,$5)', [propT, tailspin, bodyT, fingerprint(bodyT), theo])
await db.query(`SELECT set_config('portal.principal_id', $1, true)`, [avery]) // the approval trigger requires the acting approver
await db.query(`INSERT INTO portal.approvals (proposal_id, version, org_id, decision, approver, fingerprint, comment, at) VALUES ($1,1,$2,'approved',$3,$4,'Scope matches discovery; demo pricing only.',$5)`, [propT, tailspin, avery, fingerprint(bodyT), days(-33)])
await db.query('UPDATE portal.proposal_versions SET approved = true WHERE proposal_id = $1 AND version = 1', [propT])
await db.query(`UPDATE portal.proposals SET status = 'approved', approved_version = 1 WHERE id = $1`, [propT])
await db.query(`UPDATE portal.proposals SET status = 'accepted' WHERE id = $1`, [propT])
const ms = [['Signal inventory and access', 'Data', 'wigmore', -25, 'done'], ['Health score live for pilot segment', 'Platform', 'joint', -3, 'in_progress'], ['Risk plays running', 'Adoption', 'customer', 12, 'planned'], ['Retention compared with baseline', 'Programme', 'joint', 40, 'planned']] as const
for (const [i, [title, ws, side, due, status]] of ms.entries()) await db.query('INSERT INTO portal.milestones (journey_id, org_id, title, workstream, owner_side, due_date, status, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [jTheo, tailspin, title, ws, side, ymd(due), status, i])
// M11 outcome verification (fictional history). GRR: v1 returned by the approver with a reason, v2 pending verification.
// Manual review hours (lower is better): v1 verified, beyond target. The triggers in db/portal/006 run on these rows too.
const asPrincipal = (p: string) => db.query(`SELECT set_config('portal.principal_id', $1, true)`, [p])
const outcomeId = async (metric: string, unit: string, direction: string, baseline: number, target: number) => (await db.query(`INSERT INTO portal.outcomes (journey_id, org_id, metric, unit, direction, baseline, target, period_start, period_end, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id`, [jTheo, tailspin, metric, unit, direction, baseline, target, ymd(-30), ymd(60)])).rows[0].id as string
const result = async (o: string, version: number, actual: number, source: string, by: string, at: Date) => {
  await asPrincipal(by)
  await db.query(`INSERT INTO portal.outcome_versions (outcome_id, org_id, journey_id, version, kind, actual, source, created_by, created_at) VALUES ($1,$2,$3,$4,'result',$5,$6,$7,$8)`, [o, tailspin, jTheo, version, actual, source, by, at])
  await db.query(`UPDATE portal.outcomes SET actual = $2, current_version = $3, status = 'result_recorded', evidence = evidence || $4::jsonb WHERE id = $1`, [o, actual, version, JSON.stringify([{ label: source, recordedAt: at.toISOString().slice(0, 10), source: 'demo' }])])
  await ev(tailspin, jTheo, 'outcome_recorded', by, at, { outcome: o, version })
}
const evidenceFor = async (o: string, version: number, source: string, by: string, at: Date) => {
  await asPrincipal(by)
  await db.query(`INSERT INTO portal.outcome_versions (outcome_id, org_id, journey_id, version, kind, source, created_by, created_at) VALUES ($1,$2,$3,$4,'evidence',$5,$6,$7)`, [o, tailspin, jTheo, version, source, by, at])
  await db.query(`UPDATE portal.outcomes SET status = 'evidence_submitted' WHERE id = $1`, [o]); await ev(tailspin, jTheo, 'outcome_evidence_submitted', by, at, { outcome: o, version })
  await db.query(`UPDATE portal.outcomes SET status = 'verification_pending' WHERE id = $1`, [o]); await ev(tailspin, jTheo, 'outcome_verification_requested', by, at, { outcome: o, version })
}
const review = async (o: string, version: number, decision: 'verified' | 'returned', reason: string | null, at: Date) => {
  await asPrincipal(avery)
  await db.query(`INSERT INTO portal.outcome_verifications (outcome_id, org_id, journey_id, version, decision, reviewer, reason, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [o, tailspin, jTheo, version, decision, avery, reason, at])
  await db.query(`UPDATE portal.outcomes SET status = $2, verified_version = CASE WHEN $2 = 'verified' THEN current_version ELSE verified_version END WHERE id = $1`, [o, decision])
  await ev(tailspin, jTheo, decision === 'verified' ? 'outcome.verified' : 'outcome_returned', avery, at, { outcome: o, version })
}
const grr = await outcomeId('Gross revenue retention', '%', 'increase', 86, 91)
await result(grr, 1, 87, 'Monthly renewal tracker (demo data)', theo, days(-9)); await evidenceFor(grr, 1, 'Tracker screenshot (demo data)', theo, days(-9))
await review(grr, 1, 'returned', 'The tracker excludes downgrades; use the quarterly renewal report instead.', days(-7))
await result(grr, 2, 88.5, 'Quarterly renewal report (demo data)', theo, days(-2)); await evidenceFor(grr, 2, 'Quarterly renewal report export (demo data)', theo, days(-2))
const hrs = await outcomeId('Hours on manual risk reviews per week', 'hours', 'decrease', 12, 8)
await result(hrs, 1, 6, 'CSM time log (demo data)', theo, days(-12)); await evidenceFor(hrs, 1, 'Time log export for four weeks (demo data)', theo, days(-12))
await review(hrs, 1, 'verified', null, days(-10))

// M11 item 3: a fictional engagement-to-outcome chain (decision → impression → interaction → measured → verified).
// Fixed demo correlation ids so tests and screenshots can point at them; the rule versions are read from Payload.
const ruleVersion = async (ruleId: string) => Number(((await payload.find({ collection: 'personalization-rules' as never, where: { ruleId: { equals: ruleId } } as never, limit: 1, overrideAccess: true })).docs[0] as { ruleVersion?: number } | undefined)?.ruleVersion ?? 1)
const DEMO_CHAIN = { shownClicked: '00000000-0000-4000-8000-00000000c001', shownDismissed: '00000000-0000-4000-8000-00000000c002', notShown: '00000000-0000-4000-8000-00000000c003' }
const chainDecision = async (corr: string, orgId: string, journeyId: string, trigger: string, ruleId: string, slot: string | null, by: string, at: Date) => db.query(
  `INSERT INTO portal.decision_logs (org_id, journey_id, correlation_id, trigger, rule_id, rule_version, outcome, action, reason, actor, at) VALUES ($1,$2,$3,$4,$5,$6,'selected',$7,$8,$9,$10)`,
  [orgId, journeyId, corr, trigger, ruleId, await ruleVersion(ruleId), JSON.stringify({ type: slot ? 'show_engagement' : 'notify_reviewer' }), JSON.stringify({ reason: 'seeded demonstration decision (fictional)', slot, evaluated: [] }), by, at])
const engagementEvent = (kind: string, corr: string, ruleId: string, by: string, at: Date) => ev(tailspin, jTheo, `engagement_${kind}`, by, at, { ruleId, correlationId: corr, placement: 'banner', templateKey: 'banner-journey-deliver' })
await chainDecision(DEMO_CHAIN.shownClicked, tailspin, jTheo, 'portal_visit', 'journey-deliver-banner', 'banner', theo, days(-14))
await engagementEvent('impression', DEMO_CHAIN.shownClicked, 'journey-deliver-banner', theo, days(-14)); await engagementEvent('clicked', DEMO_CHAIN.shownClicked, 'journey-deliver-banner', theo, days(-14))
await chainDecision(DEMO_CHAIN.shownDismissed, tailspin, jTheo, 'portal_visit', 'journey-deliver-banner', 'banner', theo, days(-6))
await engagementEvent('impression', DEMO_CHAIN.shownDismissed, 'journey-deliver-banner', theo, days(-6)); await engagementEvent('dismissed', DEMO_CHAIN.shownDismissed, 'journey-deliver-banner', theo, days(-6))
await chainDecision(DEMO_CHAIN.notShown, contoso, jC2, 'proposal_submitted', 'proposal-review-notify', null, cora, days(-2))

// M11 item 4: assigned actions under demonstration routing (fictional): a commercial review, an outcome verification and a help request.
const assign = async (orgId: string, journeyId: string, kind: string, subject: string, version: number | null, assignee: string, by: string, due: number, at: Date) => {
  await asPrincipal(by)
  const id = (await db.query(`INSERT INTO portal.assigned_actions (org_id, journey_id, kind, subject_id, subject_version, assignee, due_date, dedupe_key, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [orgId, journeyId, kind, subject, version, assignee, ymd(due), `seed:${kind}:${subject}:${assignee}`, by, at])).rows[0].id
  await db.query(`INSERT INTO portal.assigned_action_history (action_id, org_id, journey_id, from_status, to_status, note, actor, at) VALUES ($1,$2,$3,NULL,'open','Routed (demonstration routing)',$4,$5)`, [id, orgId, journeyId, by, at])
}
await assign(contoso, jC2, 'commercial_review', prop, 1, avery, cora, 1, days(-2))
await assign(tailspin, jTheo, 'outcome_verification', grr, 2, avery, theo, 3, days(-2))
await assign(contoso, jSam, 'help_request', jSam, null, cora, sam, 1, days(-1))
await db.query(`INSERT INTO portal.outcomes (journey_id, org_id, metric, unit, direction, baseline, target, actual, period_start, period_end, is_demo) VALUES ($1,$2,'Days of warning before a churn risk','days','increase',7,30,NULL,$3,$4,true)`, [jTheo, tailspin, ymd(-30), ymd(60)])
await db.query('COMMIT')
await db.end()
console.log('seed: configuration upserted; demo organisations, personas and journeys recreated (all fictional)')
process.exit(0)
