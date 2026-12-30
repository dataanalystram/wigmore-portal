import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { Shell } from '@/components/Shell'
import { ago, Empty, eventLabel, fmtDate, NextAction, Status, withUnit } from '@/components/ui'
import { content, objectives } from '@/portal/config'
import { overview } from '@/portal/services'
import { outcomeProgress } from '@/engine/outcomes'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Overview' }
export default async function Workspace() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace')
  if (has(actor, 'experience_admin')) redirect('/internal/rules')
  const [o, objs] = await Promise.all([overview(actor), objectives()])
  const title = (k: string) => objs.find((x) => x.key === k)?.title ?? k
  const card = o.content && o.content.outcome !== 'default' && o.content.action.contentKey ? (await content([o.content.action.contentKey]))[0] : null
  const orgs = [...new Set(o.journeys.map((j) => j.org_name))]
  const seen = new Map<string, number>() // unique test ids when one person sees two journeys with the same objective
  const tid = (k: string) => { const n = seen.get(k) ?? 0; seen.set(k, n + 1); return n ? `journey-${k}-${n + 1}` : `journey-${k}` }
  return (
    <Shell actor={actor} current="/workspace">
      <div className="container page">
        <header className="page-head">
          <p className="eyebrow">Overview{orgs.length ? ` · ${orgs.join(', ')}` : ''}</p>
          <h1>{o.journeys.length ? 'Your objectives' : 'Start with an objective'}</h1>
        </header>
        <div className="split">
          <div className="stack-lg">
            <section aria-labelledby="obj-h">
              <div className="section-title"><h2 id="obj-h">Active objectives</h2><Link href="/#objectives" className="btn btn-secondary btn-sm" data-testid="new-objective">New objective</Link></div>
              {o.journeys.length === 0 ? <Empty title="No objectives yet" testId="empty-journeys" action={<Link className="btn btn-primary" href="/#objectives">Choose a starting point</Link>}>Describe what you want to achieve and we will ask only what a recommendation needs. Nothing is shared with Wigmore until you ask for a proposal review.</Empty> : (
                <ul className="list panel" data-testid="journey-list">
                  {o.journeys.map((j) => (
                    <li key={j.id}><Link className="row-link" href={`/workspace/journeys/${j.id}`} data-testid={tid(j.objective_key)}>
                      <span><strong>{j.objective_text ?? title(j.objective_key)}</strong><span className="xs muted" style={{ display: 'block' }}>{title(j.objective_key)} · {j.org_name} · updated {ago(j.updated_at)}</span></span>
                      <Status s={j.stage} />
                    </Link></li>))}
                </ul>)}
            </section>
            {o.proposals.length > 0 && <section aria-labelledby="prop-h"><div className="section-title"><h2 id="prop-h">Proposals</h2></div>
              <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Proposals table"><table className="table"><thead><tr><th>Objective</th><th>Version</th><th>Status</th></tr></thead><tbody>
                {o.proposals.map((p) => <tr key={p.id}><td><Link href={`/workspace/journeys/${p.journey_id}?tab=proposal`}>{p.objective_text ?? title(p.objective_key)}</Link></td><td className="num">v{p.current_version}</td><td><Status s={p.status} /></td></tr>)}
              </tbody></table></div></section>}
            {o.milestones.length > 0 && <section aria-labelledby="ms-h"><div className="section-title"><h2 id="ms-h">Upcoming milestones</h2>{o.delayedCount > 0 && <span className="status st-risk">{o.delayedCount} behind plan</span>}</div>
              <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Upcoming milestones table"><table className="table"><thead><tr><th>Milestone</th><th>Workstream</th><th>Due</th><th>Status</th></tr></thead><tbody>
                {o.milestones.map((m) => <tr key={m.id}><td>{m.title}</td><td className="muted">{m.workstream}</td><td className="num">{fmtDate(m.due_date)}</td><td><Status s={m.status !== 'done' && new Date(m.due_date) < new Date(new Date().toDateString()) ? 'delayed' : m.status} /></td></tr>)}
              </tbody></table></div></section>}
            {o.outcomes.length > 0 && <section aria-labelledby="out-h"><div className="section-title"><h2 id="out-h">Outcomes</h2></div>
              <ul className="list panel">{o.outcomes.map((x) => { const pr = outcomeProgress({ baseline: +x.baseline, target: +x.target, actual: x.actual === null ? null : +x.actual, direction: x.direction, periodEnd: x.period_end }); return (
                <li key={x.id}><div className="row-between"><strong>{x.metric}</strong><span className="row">{x.is_demo && <span className="fictional">Demo data</span>}<Status s={pr.status} /></span></div>
                  <p className="small muted" style={{ marginTop: 4 }}>Baseline {withUnit(+x.baseline, x.unit)} → target {withUnit(+x.target, x.unit)} · actual {x.actual === null ? 'not measured yet' : withUnit(+x.actual, x.unit)}</p></li>) })}</ul></section>}
            <section aria-labelledby="act-h"><div className="section-title"><h2 id="act-h">Recent activity</h2></div>
              {o.events.length === 0 ? <p className="small muted">No activity yet.</p> : <ul className="list panel">{o.events.map((e, i) => <li key={i} className="row-between"><span className="small">{e.by ?? 'Someone'} · {eventLabel(e.event)}</span><span className="xs dim mono">{ago(e.at)}</span></li>)}</ul>}
            </section>
          </div>
          <aside className="stack">
            <NextAction d={o.nextAction} />
            {card && <section className="panel panel-pad" data-testid="content-card" data-rule={o.content?.rule?.ruleId}><p className="eyebrow">{card.kind === 'catalogue' ? 'For your conversations' : 'Relevant to your objective'}</p><h3 style={{ marginBottom: 8 }}>{card.title}</h3><p className="small muted">{card.body}</p>{card.kind === 'case-study' && <span className="fictional" style={{ marginTop: 10 }}>Fictional</span>}</section>}
            {o.metrics && <section className="panel panel-pad" data-testid="pilot-metrics"><p className="eyebrow">Pilot evidence (measured, not projected)</p>
              <dl className="kv" style={{ gridTemplateColumns: '1fr auto', marginTop: 8 }}>
                <dt>Journeys in scope</dt><dd className="num">{o.metrics.journeys}</dd><dt>Discovery completed</dt><dd className="num">{o.metrics.discovery_completed}</dd>
                <dt>Avg discovery time</dt><dd className="num">{o.metrics.avg_discovery_minutes ?? '—'} min</dd><dt>Proposal versions</dt><dd className="num">{o.metrics.proposal_versions}</dd>
                <dt>Avg time to approval</dt><dd className="num">{o.metrics.avg_minutes_to_approval ?? '—'} min</dd></dl>
              <p className="xs dim" style={{ marginTop: 10 }}>No baseline recorded yet: no improvement is claimed.</p></section>}
          </aside>
        </div>
      </div>
    </Shell>
  )
}
