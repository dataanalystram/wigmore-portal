import Link from 'next/link'
import type { Decision } from '@/engine/decision'
import type { outcomeScale } from '@/engine/outcomes'

export const STAGES = ['discover', 'recommend', 'validate', 'approve', 'deliver', 'measure'] as const
const STAGE_LABEL: Record<string, string> = { discover: 'Discovery', clarify: 'Clarify', recommend: 'Recommendation', validate: 'Draft proposal', approve: 'Commercial review', deliver: 'Delivery', measure: 'Measure', closed: 'Closed' }
export const stageLabel = (s: string) => STAGE_LABEL[s] ?? s
const TONE: Record<string, string> = { draft: '', in_review: 'st-info', changes_requested: 'st-warn', approved: 'st-ok', accepted: 'st-ok', withdrawn: '', planned: '', in_progress: 'st-info', done: 'st-ok', delayed: 'st-risk',
  discover: 'st-info', recommend: 'st-info', validate: 'st-info', approve: 'st-info', /* same tone as the proposal's in_review */ deliver: 'st-ok', met: 'st-ok', on_track: 'st-ok', off_track: 'st-warn', regressed: 'st-risk', not_measured: '', previewed: 'st-info', delivered: 'st-ok', suppressed: '', rejected: 'st-risk', exceeded: 'st-ok', measure: 'st-ok',
  evidence_confident: 'st-ok', evidence_needs_validation: 'st-warn', evidence_insufficient_evidence: 'st-risk',
  ov_target_set: '', ov_result_recorded: 'st-info', ov_evidence_submitted: 'st-info', ov_verification_pending: 'st-warn', ov_verified: 'st-ok', ov_returned: 'st-risk' }
const LABEL: Record<string, string> = { in_review: 'In commercial review', changes_requested: 'Changes requested', rejected: 'Declined', in_progress: 'In progress', on_track: 'On track', off_track: 'Off track', not_measured: 'Not measured', exceeded: 'Target exceeded',
  // Recommendation chip: says what it measures (how complete the discovery evidence is), not delivery progress.
  evidence_confident: 'Evidence complete', evidence_needs_validation: 'Evidence: needs validation', evidence_insufficient_evidence: 'Evidence insufficient',
  // Outcome verification (M11): self-reported until an authorised reviewer verifies it.
  ov_target_set: 'Target set', ov_result_recorded: 'Result recorded (self-reported)', ov_evidence_submitted: 'Evidence submitted', ov_verification_pending: 'Verification pending', ov_verified: 'Verified', ov_returned: 'Returned' }
export const Status = ({ s, testId }: { s: string; testId?: string }) => <span className={`status ${TONE[s] ?? ''}`} data-testid={testId}>{LABEL[s] ?? stageLabel(s).replace(/_/g, ' ')}</span>
/** 7 days, 38%, 120 (unit 'value' is unitless). */
export const withUnit = (n: number | string, unit?: string | null) => (!unit || unit === 'value' ? `${n}` : unit === '%' ? `${n}%` : `${n} ${unit}`)
const OWNER: Record<string, string> = { wigmore: 'Wigmore', customer: 'Customer', joint: 'Joint' }
export const ownerLabel = (s: string) => OWNER[s] ?? s
export const fmtDate = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
export const ago = (d: string | Date) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
const EVENT_LABEL: Record<string, string> = { journey_started: 'Started discovery', answer_saved: 'Saved an answer', discovery_completed: 'Completed discovery', proposal_drafted: 'Drafted a proposal', proposal_submitted: 'Submitted for commercial review', proposal_approved: 'Approved a proposal version', proposal_changes_requested: 'Requested changes', proposal_revised: 'Revised the proposal', proposal_accepted: 'Accepted the proposal', proposal_rejected: 'Declined a proposal version', proposal_withdrawn: 'Withdrew a proposal', measurement_started: 'Started measuring the outcome', outcome_recorded: 'Recorded an outcome result', outcome_evidence_submitted: 'Submitted outcome evidence', outcome_verification_requested: 'Requested outcome verification', 'outcome.verified': 'Verified an outcome', outcome_returned: 'Returned an outcome result', milestone_delayed: 'Marked a milestone delayed', milestone_done: 'Completed a milestone', milestone_in_progress: 'Started a milestone' }
export const eventLabel = (e: string) => EVENT_LABEL[e] ?? e.replace(/_/g, ' ')

/** The decision engine's selected next action, with its explanation (rule id + version) for traceability. */
export function NextAction({ d, testId = 'next-action' }: { d: Decision | null; testId?: string }) {
  if (!d) return null
  return (
    <section className="next-action" data-testid={testId} data-rule={d.rule?.ruleId ?? 'default'}>
      <p className="eyebrow">{d.action.type === 'show_corrective_action' ? 'Needs attention' : 'Next step'}</p>
      <h3>{d.action.label}</h3>
      {d.action.href && <Link className="btn btn-primary btn-sm" href={d.action.href} data-testid={`${testId}-link`} style={{ marginTop: 8 }}>{d.action.type === 'show_corrective_action' ? 'Review delivery' : 'Continue'}</Link>}
      <p className="why">{d.rule ? `${d.rule.ruleId} · v${d.rule.version} · ${d.outcome}` : 'default · no rule matched'}</p>
    </section>
  )
}
export function Empty({ title, children, action, testId }: { title: string; children: React.ReactNode; action?: React.ReactNode; testId?: string }) {
  return <div className="empty" data-testid={testId}><h3>{title}</h3><p>{children}</p>{action}</div>
}

/**
 * Outcome meter on a scale that spans baseline → target and stretches to include the actual, so a result beyond
 * target (or below baseline) is visibly different from "exactly met". Positions come from outcomeScale().
 */
export function OutcomeMeter({ scale, baseline, target, actual, testId }: { scale: ReturnType<typeof outcomeScale>; baseline: string; target: string; actual: string | null; testId?: string }) {
  const pct = (x: number) => `${(x * 100).toFixed(2)}%`
  const from = scale.actualAt === null ? scale.baselineAt : Math.min(scale.baselineAt, scale.actualAt)
  const to = scale.actualAt === null ? scale.baselineAt : Math.max(scale.baselineAt, scale.actualAt)
  const share = scale.raw === null ? null : Math.round(scale.raw * 100)
  const summary = scale.raw === null ? 'Not measured yet' : scale.exceeded ? `Beyond target: ${share}% of the planned improvement` : scale.belowBaseline ? 'Worse than the baseline' : `${share}% of the planned improvement`
  return (
    <div className="meter" data-testid={testId} data-exceeded={scale.exceeded} data-below={scale.belowBaseline}>
      <div className="meter-track" role="img" aria-label={`${summary}. Baseline ${baseline}, target ${target}${actual ? `, actual ${actual}` : ''}.`}>
        <span className={`meter-fill${scale.belowBaseline ? ' risk' : ''}`} style={{ left: pct(from), width: pct(to - from) }} />
        <i className="meter-mark target" style={{ left: pct(scale.targetAt) }} data-testid={testId ? `${testId}-target` : undefined} />
        {scale.baselineAt > 0 && <i className="meter-mark base" style={{ left: pct(scale.baselineAt) }} />}
      </div>
      {/* Beyond target the target mark moves inward, so its label sits under the mark (M11 design nit), kept off the edges. */}
      {scale.exceeded && <div className="meter-target-row"><span style={{ left: pct(Math.min(0.88, Math.max(0.12, scale.targetAt))) }} data-testid={testId ? `${testId}-target-label` : undefined}>Target {target}</span></div>}
      <div className="meter-scale"><span>Baseline {baseline}</span><span className={scale.exceeded ? 'ok' : undefined}>{actual === null ? 'Not measured yet' : `Actual ${actual} · ${summary.toLowerCase()}`}</span>{scale.exceeded ? <span aria-hidden="true" /> : <span>Target {target}</span>}</div>
    </div>
  )
}
