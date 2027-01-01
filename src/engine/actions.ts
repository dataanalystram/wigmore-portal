/**
 * Assigned actions (M11 item 4): who gets which piece of human work, by when, and how its status moves. Pure.
 * Routing is DEMONSTRATION routing (docs/DECISION-REGISTER.md DR-M11-4): recipients come from existing memberships and
 * due dates are fixed offsets, both placeholders until an assignment and SLA model is agreed. Mirrors db/portal/007.
 */
export const ACTION_KINDS = ['discovery_review', 'commercial_review', 'help_request', 'outcome_verification'] as const
export type ActionKind = (typeof ACTION_KINDS)[number]
export type ActionStatus = 'open' | 'responded' | 'correction_requested' | 'completed' | 'cancelled'
export type ActionMove = 'respond' | 'request_correction' | 'complete'

/** Demonstration routing: recipients (by membership relation) and due-date offset in days. */
export const ROUTING: Record<ActionKind, { label: string; to: string; dueDays: number; manual: boolean }> = {
  discovery_review: { label: 'Discovery review', to: 'consultants delegated to the organisation', dueDays: 3, manual: true },
  commercial_review: { label: 'Commercial review', to: 'approvers assigned to the organisation, except the version author', dueDays: 2, manual: false },
  help_request: { label: 'Help request', to: 'consultants delegated to the organisation', dueDays: 2, manual: true },
  outcome_verification: { label: 'Outcome verification', to: 'assigned approvers and delegated consultants who did not record the result', dueDays: 5, manual: false },
}
export const dueDate = (kind: ActionKind, from: Date) => new Date(from.getTime() + ROUTING[kind].dueDays * 86400000).toISOString().slice(0, 10)

const MOVE_TO: Record<ActionMove, ActionStatus> = { respond: 'responded', request_correction: 'correction_requested', complete: 'completed' }
export type MoveResult = { ok: true; to: ActionStatus } | { ok: false; status: 403 | 409 | 422; error: string }
/** Only the assignee moves a manual action; completed and cancelled are closed; a response or correction needs a note. */
export function actionMove(a: { kind: ActionKind; status: ActionStatus; isAssignee: boolean }, move: ActionMove, note?: string): MoveResult {
  if (!a.isAssignee) return { ok: false, status: 403, error: 'Only the person this is assigned to can act on it.' }
  if (!ROUTING[a.kind].manual) return { ok: false, status: 409, error: 'This action completes when its review is recorded.' }
  if (a.status === 'completed' || a.status === 'cancelled') return { ok: false, status: 409, error: 'This action is closed.' }
  if (move === 'respond' && a.kind !== 'help_request') return { ok: false, status: 409, error: 'Only a help request takes a response.' }
  if ((move === 'respond' || move === 'request_correction') && (note ?? '').trim().length < 5) return { ok: false, status: 422, error: 'Add a short note for the customer.' }
  return { ok: true, to: MOVE_TO[move] }
}

/**
 * Status of a derived action from its subject: a commercial review is completed once a review row for that version exists,
 * cancelled when the proposal left review without one (withdrawn); an outcome verification is completed once that version
 * was verified or returned, cancelled when a newer result superseded it.
 */
export function derivedStatus(kind: ActionKind, stored: ActionStatus, subject: { reviewed?: boolean; stillPending?: boolean } = {}): ActionStatus {
  if (ROUTING[kind].manual) return stored
  if (subject.reviewed) return 'completed'
  return subject.stillPending ? 'open' : 'cancelled'
}
export const isOverdue = (due: string, status: ActionStatus, today = new Date()) => (status === 'open' || status === 'correction_requested') && due < today.toISOString().slice(0, 10)
