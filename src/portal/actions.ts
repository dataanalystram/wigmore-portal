/**
 * Assigned actions (M11 item 4): routing hooks called from the existing workflows (inside their transaction), the list
 * view and the assignee's moves. Demonstration routing (DR-M11-4). RLS (db/portal/007) scopes every read and write.
 */
import { actionMove, derivedStatus, dueDate, ROUTING, type ActionKind, type ActionMove, type ActionStatus } from '../engine/actions'
import * as repo from './repo'
import { HttpError } from './services'
import { has, UUID, type Actor } from './types'
import type { Tx } from '../db/withActor'

type Route = { kind: ActionKind; journey: { id: string; org_id: string }; subjectId: string; subjectVersion?: number | null; assignees: string[]; key: string }
/** Create one action per assignee (idempotent by dedupe key) with its first history row. */
export async function route(t: Tx, a: Actor, r: Route) {
  let n = 0
  for (const who of [...new Set(r.assignees)]) {
    const ins = await t.query(`INSERT INTO portal.assigned_actions (org_id, journey_id, kind, subject_id, subject_version, assignee, due_date, dedupe_key, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`, [r.journey.org_id, r.journey.id, r.kind, r.subjectId, r.subjectVersion ?? null, who, dueDate(r.kind, new Date()), `${r.key}:${who}`, a.principalId])
    if (ins.rowCount) {
      await t.query(`INSERT INTO portal.assigned_action_history (action_id, org_id, journey_id, from_status, to_status, note, actor) VALUES ($1,$2,$3,NULL,'open',$4,$5)`, [ins.rows[0].id, r.journey.org_id, r.journey.id, `Routed (demonstration routing): ${ROUTING[r.kind].to}`, a.principalId])
      n++
    }
  }
  return n
}
const consultants = async (t: Tx, org: string) => (await t.query('SELECT principal_id FROM portal.org_consultants($1)', [org])).rows.map((r) => r.principal_id as string)
const approvers = async (t: Tx, org: string) => (await t.query(`SELECT principal_id FROM portal.org_people($1, 'approver')`, [org])).rows.map((r) => r.principal_id as string)

export const routeDiscoveryReview = async (t: Tx, a: Actor, j: { id: string; org_id: string }, recommendationId: string) =>
  route(t, a, { kind: 'discovery_review', journey: j, subjectId: j.id, assignees: await consultants(t, j.org_id), key: `discovery-review:${recommendationId}` })
export const routeHelpRequest = async (t: Tx, a: Actor, j: { id: string; org_id: string }) =>
  route(t, a, { kind: 'help_request', journey: j, subjectId: j.id, assignees: await consultants(t, j.org_id), key: `help:${j.id}:${new Date().toISOString().slice(0, 10)}` })
export async function routeCommercialReview(t: Tx, a: Actor, j: { id: string; org_id: string }, proposalId: string, version: number, author: string, round: number) {
  return route(t, a, { kind: 'commercial_review', journey: j, subjectId: proposalId, subjectVersion: version, assignees: (await approvers(t, j.org_id)).filter((p) => p !== author), key: `commercial:${proposalId}:v${version}:r${round}` })
}
export async function routeOutcomeVerification(t: Tx, a: Actor, j: { id: string; org_id: string }, outcomeId: string, version: number) {
  const authors = new Set((await t.query('SELECT DISTINCT created_by FROM portal.outcome_versions WHERE outcome_id = $1', [outcomeId])).rows.map((r) => r.created_by as string))
  const people = [...(await approvers(t, j.org_id)), ...(await consultants(t, j.org_id))].filter((p) => !authors.has(p))
  return route(t, a, { kind: 'outcome_verification', journey: j, subjectId: outcomeId, subjectVersion: version, assignees: people, key: `verify:${outcomeId}:v${version}` })
}

export type ActionRow = { id: string; kind: ActionKind; status: ActionStatus; stored: ActionStatus; due_date: string; assignee: string; assignee_name: string | null; org_name: string | null; journey_id: string; objective_key: string; objective_text: string | null; subject_id: string; subject_version: number | null; created_at: string; mine: boolean; history: { from_status: string | null; to_status: string; note: string | null; by_name: string | null; at: string }[] }
/** Every action in the actor's scope: assigned to them first, then the rest of their organisations' (read-only). */
export async function listActions(a: Actor) {
  if (has(a, 'experience_admin')) throw new HttpError(403, 'Assigned actions are for people working on journeys.')
  return repo.tx(a, async (t) => {
    const rows = (await t.query(`SELECT x.*, to_char(x.due_date, 'YYYY-MM-DD') AS due_date, p.display_name AS assignee_name, o.name AS org_name, j.objective_key, j.objective_text,
        (SELECT EXISTS (SELECT 1 FROM portal.approvals ap WHERE x.kind = 'commercial_review' AND ap.proposal_id::text = x.subject_id AND ap.version = x.subject_version AND ap.at >= x.created_at)
             OR EXISTS (SELECT 1 FROM portal.outcome_verifications ov WHERE x.kind = 'outcome_verification' AND ov.outcome_id::text = x.subject_id AND ov.version = x.subject_version)) AS reviewed,
        (SELECT EXISTS (SELECT 1 FROM portal.proposals pr WHERE x.kind = 'commercial_review' AND pr.id::text = x.subject_id AND pr.status = 'in_review' AND pr.current_version = x.subject_version)
             OR EXISTS (SELECT 1 FROM portal.outcomes oc WHERE x.kind = 'outcome_verification' AND oc.id::text = x.subject_id AND oc.status = 'verification_pending' AND oc.current_version = x.subject_version)) AS still_pending
      FROM portal.assigned_actions x JOIN portal.journeys j ON j.id = x.journey_id LEFT JOIN portal.organizations o ON o.id = x.org_id LEFT JOIN portal.people_in_scope p ON p.id = x.assignee
      ORDER BY (x.assignee = $1) DESC, x.due_date, x.created_at LIMIT 200`, [a.principalId])).rows
    const hist = rows.length ? (await t.query(`SELECT h.action_id, h.from_status, h.to_status, h.note, h.at, p.display_name AS by_name FROM portal.assigned_action_history h LEFT JOIN portal.people_in_scope p ON p.id = h.actor WHERE h.action_id = ANY($1::uuid[]) ORDER BY h.at, h.id`, [rows.map((r) => r.id)])).rows : []
    return rows.map((r): ActionRow => ({ ...r, stored: r.status, status: derivedStatus(r.kind, r.status, { reviewed: r.reviewed, stillPending: r.still_pending }), mine: r.assignee === a.principalId,
      history: hist.filter((h) => h.action_id === r.id).map((h) => ({ from_status: h.from_status, to_status: h.to_status, note: h.note, by_name: h.by_name, at: new Date(h.at).toISOString() })) }))
  })
}

/**
 * The assignee responds, asks the customer for a correction, or completes. Audited; the database re-checks the assignee.
 * The row is read first WITHOUT a lock: FOR UPDATE applies the UPDATE policy (assignee only), which would hide a row the
 * actor can see but may not move and turn a 403 into a 404. A row outside the actor's scope stays a 404 (no existence leak).
 * Only a permitted move then locks the row and re-checks it.
 */
export async function moveAction(a: Actor, id: string, input: { move: ActionMove; note?: string }) {
  return repo.tx(a, async (t) => {
    const seen = UUID.test(id) ? (await t.query('SELECT * FROM portal.assigned_actions WHERE id = $1', [id])).rows[0] : null
    if (!seen) { await repo.audit(t, a, input.move, 'assigned_action', UUID.test(id) ? id : null, 'denied'); throw new HttpError(404, 'This item is not available to you.') }
    const pre = actionMove({ kind: seen.kind, status: seen.status, isAssignee: seen.assignee === a.principalId }, input.move, input.note)
    if (!pre.ok) { await repo.audit(t, a, input.move, 'assigned_action', seen.id, 'denied', seen.org_id); throw new HttpError(pre.status, pre.error) }
    const x = (await t.query('SELECT * FROM portal.assigned_actions WHERE id = $1 FOR UPDATE', [seen.id])).rows[0]
    const m = x ? actionMove({ kind: x.kind, status: x.status, isAssignee: x.assignee === a.principalId }, input.move, input.note) : { ok: false as const, status: 409, error: 'This item changed; reload and try again.' }
    if (!m.ok) { await repo.audit(t, a, input.move, 'assigned_action', seen.id, 'denied', seen.org_id); throw new HttpError(m.status, m.error) }
    const note = input.note?.trim().slice(0, 1000) || null
    await t.query(`INSERT INTO portal.assigned_action_history (action_id, org_id, journey_id, from_status, to_status, note, actor) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [x.id, x.org_id, x.journey_id, x.status, m.to, note, a.principalId])
    await t.query(`UPDATE portal.assigned_actions SET status = $2, updated_at = now() WHERE id = $1`, [x.id, m.to])
    await repo.event(t, a, x.org_id, x.journey_id, `action_${m.to}`, { action: x.id, kind: x.kind })
    // A response or a correction request reaches the customer who owns the journey as a portal message.
    if (note && (m.to === 'responded' || m.to === 'correction_requested')) {
      const contact = (await t.query('SELECT * FROM portal.journey_contact($1)', [x.journey_id])).rows[0]
      if (contact) await repo.engage(t, { orgId: x.org_id, journeyId: x.journey_id, recipient: contact.principal_id, channel: 'portal', templateKey: m.to === 'responded' ? 'action-response' : 'action-correction', purpose: 'service', status: 'delivered',
        subject: m.to === 'responded' ? `${a.name} replied to your request` : `${a.name} asked you to correct an answer`, body: note, dedupeKey: `action:${x.id}:${m.to}:${Date.now()}` })
    }
    await repo.audit(t, a, input.move, 'assigned_action', x.id, 'allowed', x.org_id)
    return { status: m.to }
  })
}
