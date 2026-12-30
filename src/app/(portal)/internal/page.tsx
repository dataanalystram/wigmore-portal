import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { ActionButton } from '@/components/client'
import { Shell } from '@/components/Shell'
import { ago, Empty, Status } from '@/components/ui'
import { internalHome } from '@/portal/services'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Customers' }
/** Internal: only organisations this person is explicitly authorised for (delegation, AE desk, approver assignment). */
export default async function Internal() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/internal')
  if (!has(actor, 'consultant', 'gainsight_ae', 'approver')) redirect('/workspace')
  const h = await internalHome(actor)
  return (
    <Shell actor={actor} current="/internal">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Internal · authorised customers</p><h1>Customers you can work on</h1>
          <p className="lead">Listed only where you hold an active delegation, desk or approver assignment. Expired delegations grant nothing.</p></header>
        <div className="split">
          <section className="stack-lg">
            {h.orgs.length === 0 ? <Empty title="No authorised customers" testId="no-orgs">Ask a customer administrator to delegate access to you.</Empty> : h.orgs.map((o) => (
              <div key={o.id} className="panel" data-testid={`org-${o.name.split(' ')[0].toLowerCase()}`}>
                <div className="panel-head"><h3>{o.name}</h3><span className="meta">{o.kind}{o.crm_id ? ` · ${o.crm_id}` : ''}</span></div>
                <ul className="list">{h.journeys.filter((j) => j.org_id === o.id).map((j) => (
                  <li key={j.id}><Link className="row-link" href={`/workspace/journeys/${j.id}`} data-testid={`internal-journey-${j.objective_key}`}><span><strong>{j.objective_text ?? j.objective_key}</strong><span className="xs muted" style={{ display: 'block' }}>updated {ago(j.updated_at)}</span></span><Status s={j.stage} /></Link></li>))}
                  {h.journeys.filter((j) => j.org_id === o.id).length === 0 && <li className="small muted">No journeys yet.</li>}</ul>
              </div>))}
          </section>
          <aside className="stack">
            {has(actor, 'consultant') && <section className="panel panel-pad stack-sm"><p className="eyebrow">Engagement</p><p className="small muted">Check unfinished assessments against the reminder rule. Emails are previewed, never sent.</p>
              <ActionButton url="/portal-api/reminders" testId="run-reminders" className="btn btn-secondary btn-sm" done="Reminder check complete: see Messages for previews">Check reminders</ActionButton></section>}
            {h.queue.length > 0 && <section className="panel"><div className="panel-head"><h3>Proposals</h3></div><ul className="list">{h.queue.slice(0, 6).map((p: any) => <li key={p.id} className="row-between"><span className="small">{p.org_name} · v{p.current_version}</span><Status s={p.status} /></li>)}</ul></section>}
          </aside>
        </div>
      </div>
    </Shell>
  )
}
