/**
 * Tenant data access. EVERY function runs inside withActor(): role portal_app + transaction-local scope, so RLS
 * decides visibility even if an app filter is wrong. Not-found and not-allowed look identical to callers (no
 * existence leak); denials are written to audit_events with ids only.
 */
import type pg from 'pg'
import { withActor, type Tx } from '../db/withActor'
import { uuidv7 } from '../lib/uuidv7'
import type { Answer, Answers } from '../engine/types'
import { ctxOf, UUID, type Actor } from './types'

export type Journey = { id: string; org_id: string; org_name: string; org_kind: string; objective_key: string; objective_text: string | null; question_set_key: string; question_set_version: number; stage: string; status: string; current_qid: string | null; started_at: string; discovery_completed_at: string | null; updated_at: string }

type AuditRow = [orgId: string | null, actor: string, action: string, resource: string, resourceId: string | null, result: string, correlationId: string]
const INSERT_AUDIT = 'INSERT INTO portal.audit_events (org_id, actor, action, resource, resource_id, result, correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)'
/** Denials recorded in the transaction a client is running, so they survive that transaction's rollback. */
const denials = new WeakMap<Tx, AuditRow[]>()
/**
 * One transaction as the actor. A denial is usually followed by a thrown HttpError, which rolls the transaction back and
 * with it the denial's audit row; so after a rollback the denials it recorded are written again in a small transaction
 * of their own (same actor scope, insert-only policy). Nothing else of the failed transaction is replayed.
 */
export async function tx<T>(a: Actor, fn: (t: Tx) => Promise<T>, pool?: pg.Pool): Promise<T> {
  const mine: AuditRow[] = []
  try {
    return await withActor(ctxOf(a), async (t) => { denials.set(t, mine); try { return await fn(t) } finally { denials.delete(t) } }, pool)
  } catch (e) {
    if (mine.length) {
      await withActor(ctxOf(a), async (t) => { for (const r of mine) await t.query(INSERT_AUDIT, r) }, pool)
        .catch((err) => console.error('audit: denial could not be written after rollback', (err as { code?: string }).code ?? 'error'))
    }
    throw e
  }
}

export async function audit(t: Tx, a: Actor, action: string, resource: string, resourceId: string | null, result: 'allowed' | 'denied' | 'error', orgId: string | null = null) {
  const row: AuditRow = [orgId, a.principalId, action, resource, resourceId && UUID.test(resourceId) ? resourceId : null, result, uuidv7()]
  await t.query(INSERT_AUDIT, row)
  if (result === 'denied') denials.get(t)?.push(row)
}

const J_SELECT = `SELECT j.*, o.name AS org_name, o.kind AS org_kind FROM portal.journeys j JOIN portal.organizations o ON o.id = j.org_id`
// Partners see the journey via grant but not the organisation row: fall back to a neutral label.
const J_SELECT_P = `SELECT j.*, COALESCE(o.name, 'Shared journey') AS org_name, COALESCE(o.kind, 'customer') AS org_kind FROM portal.journeys j LEFT JOIN portal.organizations o ON o.id = j.org_id`

export async function listOrgs(t: Tx) { return (await t.query('SELECT id, name, kind, crm_id FROM portal.organizations ORDER BY name')).rows as { id: string; name: string; kind: string; crm_id: string | null }[] }
export async function listJourneys(t: Tx) { return (await t.query(`${J_SELECT_P} ORDER BY j.updated_at DESC`)).rows as Journey[] }

/** Load one journey or null. Records a sanitised denial when the id is not visible. */
export async function getJourney(t: Tx, a: Actor, id: string): Promise<Journey | null> {
  if (!UUID.test(id)) { await audit(t, a, 'read', 'journey', null, 'denied'); return null }
  const j = (await t.query(`${J_SELECT_P} WHERE j.id = $1`, [id])).rows[0] as Journey | undefined
  if (!j) { await audit(t, a, 'read', 'journey', id, 'denied'); return null }
  return j
}

/**
 * Load one journey and lock its row until the transaction ends (SELECT … FOR UPDATE OF j), so a stage decision made on it
 * cannot race another transaction that changes the stage (security F12/F14). RLS still decides visibility: an id the actor
 * cannot see returns null exactly like getJourney (and records the same denial).
 */
export async function lockJourney(t: Tx, a: Actor, id: string): Promise<Journey | null> {
  if (!UUID.test(id)) { await audit(t, a, 'read', 'journey', null, 'denied'); return null }
  const j = (await t.query(`${J_SELECT_P} WHERE j.id = $1 FOR UPDATE OF j`, [id])).rows[0] as Journey | undefined
  if (!j) { await audit(t, a, 'read', 'journey', id, 'denied'); return null }
  return j
}

export async function createJourney(t: Tx, a: Actor, d: { orgId: string; objectiveKey: string; objectiveText?: string | null; qsKey: string; qsVersion: number; firstQid: string | null }) {
  if (!a.orgIds.includes(d.orgId)) throw new Error('not allowed')
  const r = await t.query(`INSERT INTO portal.journeys (org_id, objective_key, objective_text, question_set_key, question_set_version, current_qid, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [d.orgId, d.objectiveKey, d.objectiveText ?? null, d.qsKey, d.qsVersion, d.firstQid, a.principalId])
  const id = r.rows[0].id as string
  await event(t, a, d.orgId, id, 'journey_started', { objective: d.objectiveKey, questionSet: `${d.qsKey}@${d.qsVersion}` })
  return id
}

export async function event(t: Tx, a: Actor | null, orgId: string, journeyId: string | null, ev: string, data: Record<string, unknown> = {}) {
  await t.query('INSERT INTO portal.journey_events (org_id, journey_id, event, actor, data) VALUES ($1,$2,$3,$4,$5)', [orgId, journeyId, ev, a?.principalId ?? null, data])
}

export async function getAnswers(t: Tx, journeyId: string): Promise<Answers> {
  const rows = (await t.query('SELECT qid, state, value FROM portal.answers WHERE journey_id = $1', [journeyId])).rows
  return Object.fromEntries(rows.map((r) => [r.qid, { state: r.state, value: r.value }]))
}

/** Upsert an answer, append its revision and an answer_saved event: one transaction (atomic). */
export async function saveAnswer(t: Tx, a: Actor, j: Journey, qid: string, ans: Answer, nextQid: string | null) {
  const r = await t.query(`INSERT INTO portal.answers (journey_id, org_id, qid, state, value, updated_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (journey_id, qid) DO UPDATE SET state = EXCLUDED.state, value = EXCLUDED.value, revision = portal.answers.revision + 1, updated_by = EXCLUDED.updated_by, updated_at = now()
    RETURNING revision`, [j.id, j.org_id, qid, ans.state, JSON.stringify(ans.value), a.principalId])
  const revision = r.rows[0].revision as number
  await t.query('INSERT INTO portal.answer_revisions (journey_id, org_id, qid, revision, state, value, question_set_version, changed_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [j.id, j.org_id, qid, revision, ans.state, JSON.stringify(ans.value), j.question_set_version, a.principalId])
  await t.query('UPDATE portal.journeys SET current_qid = $2, updated_at = now() WHERE id = $1', [j.id, nextQid])
  await event(t, a, j.org_id, j.id, 'answer_saved', { qid, revision, state: ans.state })
  return revision
}

export async function revisions(t: Tx, journeyId: string, qid?: string) {
  // nosemgrep: portal-sql-string-interpolation -- the interpolated text is a constant clause; the value is the $2 parameter
  return (await t.query(`SELECT r.qid, r.revision, r.state, r.value, r.changed_at, p.display_name AS by FROM portal.answer_revisions r LEFT JOIN portal.people_in_scope p ON p.id = r.changed_by
    WHERE r.journey_id = $1 ${qid ? 'AND r.qid = $2' : ''} ORDER BY r.changed_at DESC, r.revision DESC`, qid ? [journeyId, qid] : [journeyId])).rows
}

export async function setStage(t: Tx, a: Actor, j: Journey, stage: string, ev?: string) {
  await t.query(`UPDATE portal.journeys SET stage = $2, updated_at = now(), discovery_completed_at = CASE WHEN $2 = 'recommend' AND discovery_completed_at IS NULL THEN now() ELSE discovery_completed_at END WHERE id = $1`, [j.id, stage])
  if (ev) await event(t, a, j.org_id, j.id, ev, { stage })
}

export type DecisionRow = { trigger: string; rule_id: string | null; rule_version: number | null; outcome: string; action: unknown; reason: unknown }
export async function logDecision(t: Tx, a: Actor | null, orgId: string | null, journeyId: string | null, d: DecisionRow, correlationId = uuidv7()) {
  await t.query('INSERT INTO portal.decision_logs (org_id, journey_id, correlation_id, trigger, rule_id, rule_version, outcome, action, reason, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [orgId, journeyId, correlationId, d.trigger, d.rule_id, d.rule_version, d.outcome, JSON.stringify(d.action), JSON.stringify(d.reason), a?.principalId ?? null])
  return correlationId
}
export async function decisionLog(t: Tx, journeyId: string) {
  return (await t.query('SELECT correlation_id, trigger, rule_id, rule_version, outcome, action, reason, at FROM portal.decision_logs WHERE journey_id = $1 ORDER BY at DESC, id DESC LIMIT 100', [journeyId])).rows
}
/** Times each rule fired for this journey inside its window (frequency control). */
export async function ruleHistory(t: Tx, journeyId: string | null, principal: string, windowHours = 168) {
  const rows = (await t.query(`SELECT rule_id, count(*)::int AS n FROM portal.decision_logs WHERE outcome IN ('selected','fallback') AND rule_id IS NOT NULL
    AND at > now() - make_interval(hours => $3) AND (journey_id = $1 OR ($1::uuid IS NULL AND actor = $2)) GROUP BY rule_id`, [journeyId, principal, windowHours])).rows
  return Object.fromEntries(rows.map((r) => [r.rule_id, r.n])) as Record<string, number>
}

export async function latestRecommendation(t: Tx, journeyId: string) {
  return (await t.query('SELECT * FROM portal.recommendations WHERE journey_id = $1 ORDER BY created_at DESC LIMIT 1', [journeyId])).rows[0] ?? null
}
export async function latestRoadmap(t: Tx, journeyId: string) {
  return (await t.query('SELECT * FROM portal.roadmaps WHERE journey_id = $1 ORDER BY created_at DESC LIMIT 1', [journeyId])).rows[0] ?? null
}
export async function proposalFor(t: Tx, journeyId: string) {
  const p = (await t.query('SELECT * FROM portal.proposals WHERE journey_id = $1 ORDER BY created_at DESC LIMIT 1', [journeyId])).rows[0]
  if (!p) return null
  const versions = (await t.query(`SELECT v.*, pr.display_name AS author FROM portal.proposal_versions v LEFT JOIN portal.people_in_scope pr ON pr.id = v.created_by WHERE v.proposal_id = $1 ORDER BY v.version DESC`, [p.id])).rows
  const approvals = (await t.query(`SELECT a.*, pr.display_name AS approver_name FROM portal.approvals a LEFT JOIN portal.people_in_scope pr ON pr.id = a.approver WHERE a.proposal_id = $1 ORDER BY a.at DESC`, [p.id])).rows
  return { ...p, versions, approvals }
}
export async function milestones(t: Tx, journeyId: string) {
  return (await t.query('SELECT * FROM portal.milestones WHERE journey_id = $1 ORDER BY sort, due_date', [journeyId])).rows
}
export async function outcomes(t: Tx, journeyId: string) {
  return (await t.query('SELECT * FROM portal.outcomes WHERE journey_id = $1 ORDER BY metric', [journeyId])).rows
}
export async function recentEvents(t: Tx, limit = 12) {
  // Activity feed: journey events only. Consented behavioural events (web:*) and engagement interactions are evidence,
  // not activity, and never appear in a feed other people see.
  return (await t.query(`SELECT e.event, e.data, e.at, e.journey_id, p.display_name AS by FROM portal.journey_events e LEFT JOIN portal.people_in_scope p ON p.id = e.actor
    WHERE e.event NOT LIKE 'web:%' AND e.event NOT LIKE 'engagement\\_%' ORDER BY e.at DESC, e.id DESC LIMIT $1`, [limit])).rows
}

/**
 * Exposure for frequency controls (M10): selections from the decision log (per journey and per person) and this
 * person's engagement impressions and dismissals from journey_events, over the last 400 days at most.
 */
export type ExposureRows = { selected: { rule_id: string; at: string; journey_id: string | null; actor: string | null }[]; byRule: Record<string, { impressions: number; dismissed: boolean }> }
export async function exposureRows(t: Tx, principal: string, journeyId: string | null): Promise<ExposureRows> {
  const selected = (await t.query(`SELECT rule_id, at, journey_id, actor FROM portal.decision_logs WHERE outcome IN ('selected','fallback') AND rule_id IS NOT NULL
    AND at > now() - interval '400 days' AND (actor = $1 OR ($2::uuid IS NOT NULL AND journey_id = $2)) ORDER BY at DESC LIMIT 2000`, [principal, journeyId])).rows
  const ev = (await t.query(`SELECT data->>'ruleId' AS rule_id, count(*) FILTER (WHERE event = 'engagement_impression')::int AS impressions, bool_or(event IN ('engagement_dismissed','engagement_completed')) AS dismissed
    FROM portal.journey_events WHERE actor = $1 AND event IN ('engagement_impression','engagement_dismissed','engagement_completed') AND at > now() - interval '400 days' GROUP BY 1`, [principal])).rows
  return { selected: selected.map((r) => ({ ...r, at: new Date(r.at).toISOString() })), byRule: Object.fromEntries(ev.map((r) => [r.rule_id, { impressions: r.impressions, dismissed: !!r.dismissed }])) }
}

/** Consented behavioural events of this person (web:* rows written by /portal-api/track), newest first. */
export async function behaviour(t: Tx, principal: string, days = 30) {
  return (await t.query(`SELECT event, data->>'assetKey' AS asset_key, at FROM portal.journey_events WHERE actor = $1 AND event LIKE 'web:%' AND at > now() - make_interval(days => $2) ORDER BY at DESC LIMIT 100`, [principal, days])).rows as { event: string; asset_key: string; at: Date }[]
}

/** Engagement with duplicate prevention: UNIQUE dedupe_key; a repeat returns false and sends nothing. */
export async function engage(t: Tx, e: { orgId: string; journeyId: string | null; recipient: string | null; channel: 'portal' | 'in_app' | 'internal' | 'email'; templateKey: string; ruleId?: string | null; ruleVersion?: number | null; purpose: 'transactional' | 'service' | 'marketing'; status: 'delivered' | 'suppressed' | 'previewed'; reason?: string; subject?: string; body?: string; dedupeKey: string }) {
  const r = await t.query(`INSERT INTO portal.engagements (org_id, journey_id, recipient, channel, template_key, rule_id, rule_version, purpose, status, reason, subject, body, dedupe_key)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [e.orgId, e.journeyId, e.recipient, e.channel, e.templateKey, e.ruleId ?? null, e.ruleVersion ?? null, e.purpose, e.status, e.reason ?? null, e.subject ?? null, e.body ?? null, e.dedupeKey])
  return r.rowCount === 1
}
export async function inbox(t: Tx, a: Actor) {
  return (await t.query(`SELECT * FROM portal.engagements WHERE (recipient = $1 OR (recipient IS NULL AND channel = 'portal')) ORDER BY created_at DESC LIMIT 50`, [a.principalId])).rows
}

/** Pilot evidence (prompt §24): measured from timestamps only; no baselines are assumed. */
export async function pilotMetrics(t: Tx) {
  return (await t.query(`SELECT
    count(*)::int AS journeys,
    count(*) FILTER (WHERE discovery_completed_at IS NOT NULL)::int AS discovery_completed,
    round(avg(EXTRACT(EPOCH FROM (discovery_completed_at - started_at)) / 60) FILTER (WHERE discovery_completed_at IS NOT NULL)::numeric, 1) AS avg_discovery_minutes,
    (SELECT count(*)::int FROM portal.proposal_versions) AS proposal_versions,
    (SELECT count(*)::int FROM portal.proposals WHERE status IN ('approved','accepted')) AS proposals_approved,
    (SELECT round(avg(EXTRACT(EPOCH FROM (a.at - p.created_at)) / 60)::numeric, 1) FROM portal.approvals a JOIN portal.proposals p ON p.id = a.proposal_id WHERE a.decision = 'approved') AS avg_minutes_to_approval
    FROM portal.journeys`)).rows[0]
}
