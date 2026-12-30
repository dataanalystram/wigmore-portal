import Link from 'next/link'
import type { Decision } from '@/engine/decision'

export const STAGES = ['discover', 'recommend', 'validate', 'approve', 'deliver', 'measure'] as const
const STAGE_LABEL: Record<string, string> = { discover: 'Discovery', clarify: 'Clarify', recommend: 'Recommendation', validate: 'Draft proposal', approve: 'Commercial review', deliver: 'Delivery', measure: 'Measure', closed: 'Closed' }
export const stageLabel = (s: string) => STAGE_LABEL[s] ?? s
const TONE: Record<string, string> = { draft: '', in_review: 'st-info', changes_requested: 'st-warn', approved: 'st-ok', accepted: 'st-ok', withdrawn: '', planned: '', in_progress: 'st-info', done: 'st-ok', delayed: 'st-risk',
  discover: 'st-info', recommend: 'st-info', validate: 'st-info', approve: 'st-warn', deliver: 'st-ok', met: 'st-ok', on_track: 'st-ok', off_track: 'st-warn', regressed: 'st-risk', not_measured: '', previewed: 'st-info', delivered: 'st-ok', suppressed: '' }
const LABEL: Record<string, string> = { in_review: 'In review', changes_requested: 'Changes requested', in_progress: 'In progress', on_track: 'On track', off_track: 'Off track', not_measured: 'Not measured' }
export const Status = ({ s, testId }: { s: string; testId?: string }) => <span className={`status ${TONE[s] ?? ''}`} data-testid={testId}>{LABEL[s] ?? stageLabel(s).replace(/_/g, ' ')}</span>
/** 7 days, 38%, 120 (unit 'value' is unitless). */
export const withUnit = (n: number | string, unit?: string | null) => (!unit || unit === 'value' ? `${n}` : unit === '%' ? `${n}%` : `${n} ${unit}`)
const OWNER: Record<string, string> = { wigmore: 'Wigmore', customer: 'Customer', joint: 'Joint' }
export const ownerLabel = (s: string) => OWNER[s] ?? s
export const fmtDate = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
export const ago = (d: string | Date) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
const EVENT_LABEL: Record<string, string> = { journey_started: 'Started discovery', answer_saved: 'Saved an answer', discovery_completed: 'Completed discovery', proposal_drafted: 'Drafted a proposal', proposal_submitted: 'Submitted for commercial review', proposal_approved: 'Approved a proposal version', proposal_changes_requested: 'Requested changes', proposal_revised: 'Revised the proposal', proposal_accepted: 'Accepted the proposal', outcome_recorded: 'Recorded outcome evidence', milestone_delayed: 'Marked a milestone delayed', milestone_done: 'Completed a milestone', milestone_in_progress: 'Started a milestone' }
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
