import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { ActionControls } from '@/components/ActionControls'
import { Shell } from '@/components/Shell'
import { fmtDate, Status } from '@/components/ui'
import { isOverdue, ROUTING } from '@/engine/actions'
import { listActions, type ActionRow } from '@/portal/actions'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Assigned actions' }
const STATUS_LABEL: Record<string, string> = { open: 'Open', responded: 'Responded', correction_requested: 'Correction requested', completed: 'Completed', cancelled: 'Cancelled' }
const TONE: Record<string, string> = { open: 'in_progress', responded: 'in_review', correction_requested: 'changes_requested', completed: 'done', cancelled: 'draft' }

/** Assigned actions (M11 item 4): the human work routed to people, with who, which customer, which journey, due date,
 * status and its completion history. Demonstration routing (DR-M11-4). Everything is read through the actor's RLS scope. */
export default async function Actions() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace/actions')
  if (has(actor, 'experience_admin')) redirect('/internal/rules')
  const rows = await listActions(actor)
  const mine = rows.filter((r) => r.mine), others = rows.filter((r) => !r.mine)
  const Table = ({ items, label, testId }: { items: ActionRow[]; label: string; testId: string }) => (
    <div className="panel table-wrap" tabIndex={0} role="region" aria-label={label}><table className="table evidence-table" data-testid={testId}><thead><tr><th>Action</th><th>Customer · journey</th><th>Assignee</th><th>Due</th><th>Status</th><th>History</th></tr></thead><tbody>
      {items.map((r) => { const late = isOverdue(r.due_date, r.status); return (
        <tr key={r.id} data-testid={`action-${r.id}`} data-kind={r.kind} data-status={r.status} data-mine={r.mine} data-journey={r.journey_id}>
          <td data-label="Action"><strong className="small">{ROUTING[r.kind].label}</strong>{r.mine && ROUTING[r.kind].manual && !['completed', 'cancelled'].includes(r.status) && <ActionControls id={r.id} kind={r.kind} />}
            {!ROUTING[r.kind].manual && <span className="xs dim" style={{ display: 'block' }}>Completes when the review is recorded{r.mine && r.status === 'open' ? <> · <Link href={r.kind === 'commercial_review' ? `/internal/proposals/${r.subject_id}` : `/workspace/journeys/${r.journey_id}?tab=delivery`} data-testid={`action-open-${r.id}`}>Open the review</Link></> : null}</span>}</td>
          <td className="xs" data-label="Customer · journey">{r.org_name ?? '—'}<Link href={`/workspace/journeys/${r.journey_id}`} className="dim" style={{ display: 'block' }}>{r.objective_text ?? r.objective_key}</Link></td>
          <td className="xs" data-label="Assignee">{r.mine ? 'You' : r.assignee_name ?? '—'}</td>
          <td className="xs num" data-label="Due">{fmtDate(r.due_date)}{late && <span className="status st-risk" style={{ marginLeft: 6 }}>Overdue</span>}</td>
          <td data-label="Status"><span data-testid={`action-status-${r.id}`}><Status s={TONE[r.status]} /></span><span className="sr-only"> {STATUS_LABEL[r.status]}</span><span className="xs dim" style={{ display: 'block' }}>{STATUS_LABEL[r.status]}</span></td>
          <td className="xs" data-label="History"><details className="why-details"><summary className="xs">{r.history.length} {r.history.length === 1 ? 'entry' : 'entries'}</summary><ol className="ticks">
            {r.history.map((h, i) => <li key={i}>{h.from_status ? `${STATUS_LABEL[h.from_status] ?? h.from_status} → ` : ''}{STATUS_LABEL[h.to_status] ?? h.to_status} · {h.by_name ?? '—'} · {fmtDate(h.at)}{h.note ? ` · “${h.note}”` : ''}</li>)}
            {!ROUTING[r.kind].manual && r.status !== 'open' && <li>{STATUS_LABEL[r.status]} with the {r.kind === 'commercial_review' ? 'commercial review record' : 'outcome review record'}</li>}
          </ol></details></td>
        </tr>) })}
    </tbody></table></div>)
  return (
    <Shell actor={actor} current="/workspace/actions">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Human workflows</p><h1>Assigned actions</h1>
          <p className="lead">Reviews and requests that need a person: discovery reviews, commercial reviews, help requests and outcome verification.</p>
          <p className="small" style={{ marginTop: 8 }}><span className="status st-warn" data-testid="routing-label">Demonstration routing</span> <span className="muted">Who receives an action and when it is due are placeholders until an assignment model is agreed (DR-M11-4).</span></p></header>
        <section aria-labelledby="mine-h" className="stack" data-testid="actions-mine"><h2 id="mine-h" className="section-h">Assigned to you</h2>
          {mine.length ? <Table items={mine} label="Actions assigned to you" testId="actions-mine-table" /> : <p className="small muted" data-testid="actions-mine-empty">Nothing is assigned to you.</p>}</section>
        <section aria-labelledby="other-h" className="stack" style={{ marginTop: 'var(--s-6)' }} data-testid="actions-others"><h2 id="other-h" className="section-h">On your organisations’ journeys</h2>
          {others.length ? <Table items={others} label="Other actions in your scope" testId="actions-others-table" /> : <p className="small muted">No other actions in your scope.</p>}</section>
      </div>
    </Shell>
  )
}
