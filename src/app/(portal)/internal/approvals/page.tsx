import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { Shell } from '@/components/Shell'
import { ago, Empty, Status } from '@/components/ui'
import { internalHome } from '@/portal/services'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Approvals' }
/** Commercial approval queue: an inbox of versions awaiting review (pattern: affectUI Agent Inbox; no code copied). */
export default async function Approvals() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/internal/approvals')
  if (!has(actor, 'approver')) redirect('/workspace')
  const h = await internalHome(actor)
  const waiting = h.queue.filter((p: any) => p.status === 'in_review')
  const done = h.queue.filter((p: any) => p.status !== 'in_review')
  return (
    <Shell actor={actor} current="/internal/approvals">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Commercial approval queue</p><h1>{waiting.length ? `${waiting.length} version${waiting.length > 1 ? 's' : ''} awaiting review` : 'Nothing awaiting review'}</h1>
          <p className="lead">Approve the exact version you reviewed. You cannot approve a version you wrote, or one from an organisation you are not assigned to.</p></header>
        {waiting.length === 0 ? <Empty title="Queue is clear" testId="empty-queue">Submitted draft proposals appear here with their scope, assumptions and fictional demo pricing.</Empty> : (
          <ul className="list panel" data-testid="approval-queue">{waiting.map((p: any) => (
            <li key={p.id}><Link className="row-link" href={`/internal/proposals/${p.id}`} data-testid={`review-${p.id}`}><span><strong>{p.objective_text ?? p.objective_key}</strong><span className="xs muted" style={{ display: 'block' }}>{p.org_name} · version {p.current_version} · submitted {ago(p.updated_at)}</span></span><span className="row"><span className="fictional">Demo pricing</span><Status s={p.status} /></span></Link></li>))}</ul>)}
        {done.length > 0 && <section className="section" style={{ marginTop: 48 }}><div className="section-title"><h2>Recently decided</h2></div><ul className="list panel">{done.map((p: any) => <li key={p.id} className="row-between"><span className="small">{p.org_name} · {p.objective_text ?? p.objective_key} · v{p.current_version}</span><Status s={p.status} /></li>)}</ul></section>}
      </div>
    </Shell>
  )
}
