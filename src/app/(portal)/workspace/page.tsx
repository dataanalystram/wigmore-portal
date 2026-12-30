import Link from 'next/link'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getActor } from '@/auth/actor'
import { Engagement, Track } from '@/components/Engagement'
import { Shell } from '@/components/Shell'
import { ago, Empty, eventLabel, fmtDate, NextAction, stageLabel, Status, withUnit } from '@/components/ui'
import type { ModuleKey } from '@/engine/experience'
import { outcomeProgress } from '@/engine/outcomes'

/** A measured duration in the unit a reader would use (round 2: "1440.0 min" read as a raw number). */
const duration = (m: number | string | null | undefined) => { if (m === null || m === undefined || m === '') return '—'; const n = Number(m); if (!Number.isFinite(n)) return '—'
  return n < 120 ? `${Math.round(n)} min` : n < 2880 ? `${(n / 60).toFixed(1).replace(/\.0$/, '')} h` : `${(n / 1440).toFixed(1).replace(/\.0$/, '')} d` }
import { CONSENT_COOKIE, performanceGranted } from '@/lib/consent'
import { content, objectives } from '@/portal/config'
import { overview } from '@/portal/services'
import { canAuthorProposal, has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Overview' }
export default async function Workspace() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace')
  if (has(actor, 'experience_admin')) redirect('/internal/rules')
  const consentPerformance = performanceGranted((await cookies()).get(CONSENT_COOKIE)?.value)
  const [o, objs] = await Promise.all([overview(actor, { consentPerformance }), objectives()])
  const title = (k: string) => objs.find((x) => x.key === k)?.title ?? k
  const card = o.content && o.content.outcome !== 'default' && o.content.action.contentKey ? (await content([o.content.action.contentKey]))[0] : null
  const orgs = [...new Set(o.journeys.map((j) => j.org_name))]
  const seen = new Map<string, number>() // unique test ids when one person sees two journeys with the same objective
  const tid = (k: string) => { const n = seen.get(k) ?? 0; seen.set(k, n + 1); return n ? `journey-${k}-${n + 1}` : `journey-${k}` }
  const exp = o.experience
  const eng = (p: string) => o.engagements.find((e) => e.placement === p)
  /** A Focus tag only tells the reader something when some journeys are not in a focus stage (design round 2). */
  const allFocus = o.journeys.length > 0 && o.journeys.every((j) => j.focus)
  const tip = (m: ModuleKey) => { const e = eng('tooltip'); return e && e.anchor === m ? <Engagement e={e} /> : null }
  const Head = ({ id, m, children, extra }: { id: string; m: ModuleKey; children: ReactNode; extra?: ReactNode }) => <div className="section-title"><span className="title-with-tip"><h2 id={id}>{children}</h2>{tip(m)}</span>{extra}</div>
  const modules: Record<ModuleKey, () => ReactNode> = {
    'review-queue': () => <section aria-labelledby="rq-h" data-testid="module-review-queue" key="review-queue"><Head id="rq-h" m="review-queue" extra={<Link className="btn btn-secondary btn-sm" href="/internal/approvals">Open the queue</Link>}>Awaiting your review</Head>
      {o.reviewQueue.length === 0 ? <p className="small muted">Nothing is waiting for review in your organisations.</p> : <ul className="list panel">{o.reviewQueue.map((p) => <li key={p.id} className="row-between"><Link href={`/internal/proposals/${p.id}`}>{p.objective_text ?? title(p.objective_key)}</Link><span className="mono xs dim">v{p.current_version}</span></li>)}</ul>}</section>,
    'assist-queue': () => <section aria-labelledby="aq-h" data-testid="module-assist-queue" key="assist-queue"><Head id="aq-h" m="assist-queue">Needs your help</Head>
      {o.assist.length === 0 && o.delayed.length === 0 ? <p className="small muted">No help requests or late milestones for your delegated customers.</p> : <ul className="list panel">
        {o.assist.map((x) => <li key={x.id} className="row-between" data-testid="assist-help"><Link href={x.journey_id ? `/workspace/journeys/${x.journey_id}` : '/workspace/messages'}>{x.subject}</Link><span className="xs dim mono">{ago(x.created_at)}</span></li>)}
        {o.delayed.map((m) => <li key={m.id} className="row-between" data-testid="assist-delayed"><Link href={`/workspace/journeys/${m.journey_id}?tab=delivery`}>Behind plan: {m.title}</Link><Status s="delayed" /></li>)}</ul>}</section>,
    catalogue: () => card ? <section aria-labelledby="cat-h" data-testid="module-catalogue" key="catalogue"><Head id="cat-h" m="catalogue">Services by deal situation</Head><p className="small muted panel panel-pad" data-testid="content-card" data-rule={o.content?.rule?.ruleId}>{card.body}</p></section> : null,
    readiness: () => { const e = eng('checklist'); return e ? <div data-testid="module-readiness" key="readiness"><Engagement e={e} /></div> : null },
    journeys: () => <section aria-labelledby="obj-h" data-testid="module-journeys" key="journeys">
      <Head id="obj-h" m="journeys" extra={canAuthorProposal(actor) ? <Link href="/#objectives" className="btn btn-secondary btn-sm" data-testid="new-objective">New objective</Link> : undefined}>{exp?.journeysTitle ?? 'Active objectives'}</Head>
      {o.journeys.length === 0 ? <Empty title="No objectives yet" testId="empty-journeys" action={<Link className="btn btn-primary" href="/#objectives">Choose a starting point</Link>}>Describe what you want to achieve and we will ask only what a recommendation needs. Nothing is shared with Wigmore until you ask for a proposal review.</Empty> : (
        <ul className="list panel" data-testid="journey-list">
          {o.journeys.map((j) => (
            <li key={j.id} data-focus={j.focus || undefined}><Link className="row-link" href={`/workspace/journeys/${j.id}`} data-testid={tid(j.objective_key)}>
              <span><strong>{j.objective_text ?? title(j.objective_key)}</strong><span className="xs muted" style={{ display: 'block' }}>{j.objective_text && j.objective_text !== title(j.objective_key) ? `${title(j.objective_key)} · ` : ''}{j.org_name} · updated {ago(j.updated_at)}</span></span>
              <span className="row" style={{ gap: 8 }}>{j.focus && !allFocus && <span className="focus-tag">Focus</span>}<Status s={j.stage} /></span>
            </Link></li>))}
        </ul>)}
      {exp && exp.emphasis.length > 0 && o.journeys.length > 0 && <p className="xs dim" style={{ marginTop: 8 }} data-testid="emphasis-note">Ordered for your role: {exp.emphasis.map(stageLabel).join(', ')} first.</p>}
    </section>,
    proposals: () => o.proposals.length > 0 ? <section aria-labelledby="prop-h" data-testid="module-proposals" key="proposals"><Head id="prop-h" m="proposals">Proposals</Head>
      <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Proposals table"><table className="table"><thead><tr><th>Objective</th><th>Version</th><th>Status</th></tr></thead><tbody>
        {o.proposals.map((p) => <tr key={p.id}><td><Link href={`/workspace/journeys/${p.journey_id}?tab=proposal`}>{p.objective_text ?? title(p.objective_key)}</Link></td><td className="num">v{p.current_version}</td><td><Status s={p.status} /></td></tr>)}
      </tbody></table></div></section> : null,
    milestones: () => o.milestones.length > 0 ? <section aria-labelledby="ms-h" data-testid="module-milestones" key="milestones"><Head id="ms-h" m="milestones" extra={o.delayedCount > 0 ? <span className="status st-risk">{o.delayedCount} behind plan</span> : undefined}>Upcoming milestones</Head>
      <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Upcoming milestones table"><table className="table"><thead><tr><th>Milestone</th><th>Workstream</th><th>Due</th><th>Status</th></tr></thead><tbody>
        {o.milestones.map((m) => <tr key={m.id}><td>{m.title}</td><td className="muted">{m.workstream}</td><td className="num">{fmtDate(m.due_date)}</td><td><Status s={m.status !== 'done' && new Date(m.due_date) < new Date(new Date().toDateString()) ? 'delayed' : m.status} /></td></tr>)}
      </tbody></table></div></section> : null,
    outcomes: () => o.outcomes.length > 0 ? <section aria-labelledby="out-h" data-testid="module-outcomes" key="outcomes"><Head id="out-h" m="outcomes">Outcomes</Head>
      <ul className="list panel">{o.outcomes.map((x) => { const pr = outcomeProgress({ baseline: +x.baseline, target: +x.target, actual: x.actual === null ? null : +x.actual, direction: x.direction, periodEnd: x.period_end }); return (
        <li key={x.id}><div className="row-between"><strong>{x.metric}</strong><span className="row">{x.is_demo && <span className="fictional">Demo data</span>}<Status s={pr.status} /></span></div>
          <p className="small muted" style={{ marginTop: 4 }}>Baseline {withUnit(+x.baseline, x.unit)} → target {withUnit(+x.target, x.unit)} · actual {x.actual === null ? 'not measured yet' : withUnit(+x.actual, x.unit)}</p></li>) })}</ul></section> : null,
    resources: () => { const e = eng('card'); return e ? <div data-testid="module-resources" key="resources"><Engagement e={e} /></div> : null },
    metrics: () => o.metrics ? <section className="panel panel-pad" data-testid="pilot-metrics" key="metrics"><p className="eyebrow">Pilot evidence (measured, not projected)</p>
      <dl className="kv" style={{ gridTemplateColumns: '1fr auto', marginTop: 8 }}>
        <dt>Journeys in scope</dt><dd className="num">{o.metrics.journeys}</dd><dt>Discovery completed</dt><dd className="num">{o.metrics.discovery_completed}</dd>
        <dt>Avg discovery time</dt><dd className="num">{duration(o.metrics.avg_discovery_minutes)}</dd><dt>Proposal versions</dt><dd className="num">{o.metrics.proposal_versions}</dd>
        <dt>Avg time to approval</dt><dd className="num">{duration(o.metrics.avg_minutes_to_approval)}</dd></dl>
      <p className="xs dim" style={{ marginTop: 10 }}>No baseline recorded yet: no improvement is claimed.</p></section> : null,
    activity: () => <section aria-labelledby="act-h" data-testid="module-activity" key="activity"><Head id="act-h" m="activity">Recent activity</Head>
      {o.events.length === 0 ? <p className="small muted">No activity yet.</p> : <ul className="list panel">{o.events.map((e, i) => <li key={i} className="row-between"><span className="small">{e.by ?? 'Someone'} · {eventLabel(e.event)}</span><span className="xs dim mono">{ago(e.at)}</span></li>)}</ul>}
    </section>,
  }
  const order = exp?.modules ?? ['journeys', 'proposals', 'milestones', 'outcomes', 'activity']
  const aside: ModuleKey[] = ['metrics', 'resources']
  const banner = eng('banner'), note = eng('notification')
  return (
    <Shell actor={actor} current="/workspace">
      <Track event="page_view" assetKey="portal_overview" />
      <div className="container page" data-testid="workspace" data-persona={exp?.persona ?? 'none'} data-modules={order.join(',')}>
        <header className="page-head">
          <p className="eyebrow">Overview{orgs.length ? ` · ${orgs.join(', ')}` : ''}</p>
          <h1>{o.journeys.length || !exp ? (exp?.headline ?? 'Your objectives') : 'Start with an objective'}</h1>
          {exp && <p className="lead" data-testid="persona-lead">{exp.lead}</p>}
        </header>
        {note && <div style={{ marginBottom: 'var(--s-4)' }}><Engagement e={note} /></div>}
        {banner && <div style={{ marginBottom: 'var(--s-5)' }}><Engagement e={banner} /></div>}
        <div className="split">
          <div className="stack-lg">{order.filter((m) => !aside.includes(m)).map((m) => modules[m]())}</div>
          <aside className="stack">
            <NextAction d={o.nextAction} />
            {card && !order.includes('catalogue') && <section className="panel panel-pad" data-testid="content-card" data-rule={o.content?.rule?.ruleId}><p className="eyebrow">{card.kind === 'catalogue' ? 'For your conversations' : 'Relevant to your objective'}</p><h3 style={{ marginBottom: 8 }}>{card.title}</h3><p className="small muted">{card.body}</p>{card.kind === 'case-study' && <span className="fictional" style={{ marginTop: 10 }}>Fictional</span>}</section>}
            {order.filter((m) => aside.includes(m)).map((m) => modules[m]())}
          </aside>
        </div>
      </div>
    </Shell>
  )
}
