/** Outcome tracking (prompt §17). Progress is only computed from a measured actual; no invented achievements. */
export type OutcomeInput = { baseline: number; target: number; actual: number | null; direction: 'decrease' | 'increase'; periodEnd?: string | null }
export type OutcomeStatus = 'not_measured' | 'met' | 'on_track' | 'off_track' | 'regressed'
export function outcomeProgress(o: OutcomeInput, today = new Date()): { progress: number | null; status: OutcomeStatus } {
  if (o.actual === null || o.actual === undefined) return { progress: null, status: 'not_measured' }
  const span = o.target - o.baseline
  if (span === 0) return { progress: 1, status: 'met' }
  const raw = (o.actual - o.baseline) / span
  const progress = Math.max(0, Math.min(1, raw))
  if (raw >= 1) return { progress: 1, status: 'met' }
  if (raw < 0) return { progress: 0, status: 'regressed' }
  const ended = o.periodEnd ? new Date(o.periodEnd) < today : false
  return { progress, status: ended ? 'off_track' : raw >= 0.5 ? 'on_track' : 'off_track' }
}
/** A milestone is delayed when not done and past due. */
export const isDelayed = (m: { status: string; due_date: string }, today = new Date()) => m.status !== 'done' && new Date(m.due_date) < new Date(today.toISOString().slice(0, 10))
