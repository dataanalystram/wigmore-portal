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

/**
 * Meter geometry for an outcome (design review: a result beyond target must not look the same as "exactly met").
 * raw is the share of the planned improvement achieved (1 = target, >1 = beyond, <0 = worse than baseline).
 * The scale always spans baseline..target and stretches to include the actual: positions are 0..1 on that scale.
 */
export function outcomeScale(o: OutcomeInput): { raw: number | null; lo: number; hi: number; baselineAt: number; targetAt: number; actualAt: number | null; exceeded: boolean; belowBaseline: boolean } {
  const span = o.target - o.baseline
  const raw = o.actual === null || o.actual === undefined ? null : span === 0 ? 1 : (o.actual - o.baseline) / span
  const lo = Math.min(0, raw ?? 0), hi = Math.max(1, raw ?? 0)
  const at = (x: number) => (x - lo) / (hi - lo)
  return { raw, lo, hi, baselineAt: at(0), targetAt: at(1), actualAt: raw === null ? null : at(raw), exceeded: raw !== null && raw > 1, belowBaseline: raw !== null && raw < 0 }
}

// ---------------------------------------------------------------- M11 item 2: outcome verification (pure; mirrors db/portal/006)
export const OUTCOME_STATES = ['target_set', 'result_recorded', 'evidence_submitted', 'verification_pending', 'verified', 'returned'] as const
export type OutcomeState = (typeof OUTCOME_STATES)[number]
export type OutcomeAction = 'record' | 'submit_evidence' | 'request_verification' | 'verify' | 'return'
/** contributor: may record results and evidence (customer of the organisation, delegated consultant). reviewer: authorised
 * to verify (assigned approver or delegated consultant). authored: wrote any version of this outcome (self-verification). */
export type OutcomeCaps = { contributor: boolean; reviewer: boolean; authored: boolean }
export type OutcomeTransition = { ok: true; to: OutcomeState } | { ok: false; status: 403 | 409 | 422; error: string }

export function outcomeTransition(from: OutcomeState, action: OutcomeAction, caps: OutcomeCaps, input: { reason?: string } = {}): OutcomeTransition {
  const deny = (error: string): OutcomeTransition => ({ ok: false, status: 403, error })
  const wrong = (error: string): OutcomeTransition => ({ ok: false, status: 409, error })
  switch (action) {
    case 'record': return caps.contributor ? { ok: true, to: 'result_recorded' } : deny('Results are recorded by the customer or the delivery team.')
    case 'submit_evidence':
      if (!caps.contributor) return deny('Evidence is submitted by the customer or the delivery team.')
      return from === 'result_recorded' || from === 'evidence_submitted' ? { ok: true, to: 'evidence_submitted' } : wrong('Record a result before submitting evidence.')
    case 'request_verification':
      if (!caps.contributor) return deny('Verification is requested by the customer or the delivery team.')
      return from === 'evidence_submitted' ? { ok: true, to: 'verification_pending' } : wrong('Submit evidence before requesting verification.')
    case 'verify': case 'return':
      if (!caps.reviewer) return deny('Only an authorised reviewer can verify outcomes for this organisation.')
      if (caps.authored) return deny('You recorded or evidenced this result, so someone else must verify it.')
      if (from !== 'verification_pending') return wrong('This result is not waiting for verification.')
      if (action === 'return' && (input.reason ?? '').trim().length < 5) return { ok: false, status: 422, error: 'Say why the result is returned (a short reason).' }
      return { ok: true, to: action === 'verify' ? 'verified' : 'returned' }
  }
}

export type Achievement = 'not_measured' | 'not_achieved' | 'achieved' | 'exceeded'
/** Achieved = at the target; exceeded = better than the target, where "better" follows the metric's direction
 * (lower is better for 'decrease', higher is better for 'increase'). */
export function achievement(o: { target: number; actual: number | null; direction: 'decrease' | 'increase' }): Achievement {
  if (o.actual === null || o.actual === undefined || !Number.isFinite(o.actual)) return 'not_measured'
  const d = o.direction === 'decrease' ? o.target - o.actual : o.actual - o.target
  if (Math.abs(d) < 1e-9) return 'achieved'
  return d > 0 ? 'exceeded' : 'not_achieved'
}

export type VersionRow = { version: number; kind: 'result' | 'evidence'; actual: number | string | null; source: string; created_by: string; by?: string | null; created_at: string | Date }
export type ReviewRow = { version: number; decision: 'verified' | 'returned'; reviewer: string; reviewer_name?: string | null; reason: string | null; at: string | Date }
export type VersionView = { version: number; actual: number; source: string; by: string | null; at: string; evidence: { source: string; by: string | null; at: string }[]; reviews: { decision: 'verified' | 'returned'; by: string | null; reason: string | null; at: string }[] }
const iso = (d: string | Date) => new Date(d).toISOString()
/** History newest first: each result version with its evidence and reviews. Nothing is merged or overwritten. */
export function outcomeHistory(versions: VersionRow[], reviews: ReviewRow[]): VersionView[] {
  return versions.filter((v) => v.kind === 'result').sort((a, b) => b.version - a.version).map((r) => ({
    version: r.version, actual: Number(r.actual), source: r.source, by: r.by ?? null, at: iso(r.created_at),
    evidence: versions.filter((v) => v.kind === 'evidence' && v.version === r.version).map((e) => ({ source: e.source, by: e.by ?? null, at: iso(e.created_at) })),
    reviews: reviews.filter((x) => x.version === r.version).map((x) => ({ decision: x.decision, by: x.reviewer_name ?? null, reason: x.reason, at: iso(x.at) })),
  }))
}
/** Self-reported (latest result) versus verified (the result a reviewer verified), each with its achievement. */
export function outcomeReadings(o: { target: number; direction: 'decrease' | 'increase'; verified_version: number | null }, history: VersionView[]) {
  const latest = history[0] ?? null
  const verified = o.verified_version ? history.find((h) => h.version === o.verified_version) ?? null : null
  return {
    selfReported: latest ? { version: latest.version, actual: latest.actual, achievement: achievement({ ...o, actual: latest.actual }) } : null,
    verified: verified ? { version: verified.version, actual: verified.actual, achievement: achievement({ ...o, actual: verified.actual }), current: verified.version === latest?.version } : null,
  }
}
