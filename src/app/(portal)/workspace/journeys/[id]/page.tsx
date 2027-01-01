import Link from 'next/link'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { Engagement, Notice } from '@/components/Engagement'
import { CONSENT_COOKIE, performanceGranted } from '@/lib/consent'
import { getActor } from '@/auth/actor'
import { ActionButton, ScrollTabs } from '@/components/client'
import { OutcomeForm, ProposalEditor, ReviewForm } from '@/components/ProposalEditor'
import { Shell } from '@/components/Shell'
import { ago, Empty, fmtDate, OutcomeMeter, Status, ownerLabel, withUnit } from '@/components/ui'
import { outcomeProgress, outcomeReadings, outcomeScale } from '@/engine/outcomes'
import { OutcomeVerification } from '@/components/OutcomeVerification'
import { loadJourney } from '@/portal/services'
import { canAuthorProposal, canContribute, has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Journey' }
const TABS = [['summary', 'Summary'], ['recommendation', 'Recommendation'], ['roadmap', 'Roadmap'], ['proposal', 'Proposal'], ['delivery', 'Delivery'], ['activity', 'Decisions and history']] as const
const ACHIEVED: Record<string, string> = { not_measured: 'not measured', not_achieved: 'not at target yet', achieved: 'target achieved', exceeded: 'target exceeded' }
const GROUPS: [string, string][] = [['objective', 'Objective'], ['requirements', 'Requirements'], ['systems', 'Existing systems'], ['constraints', 'Constraints'], ['success', 'Success criteria'], ['timeline', 'Timeline'], ['context', 'Context']]

export default async function JourneyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const actor = await getActor()
  if (!actor) redirect(`/sign-in?next=/workspace/journeys/${id}`)
  const d = await loadJourney(actor, id, { engagement: true, consentPerformance: performanceGranted((await cookies()).get(CONSENT_COOKIE)?.value) })
  if (!d) notFound()
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : 'summary'
  const j = d.journey
  const rec = d.recommendation?.body
  const prop = d.proposal
  const v = prop?.versions?.[0]
  const author = canAuthorProposal(actor) && actor.orgIds.includes(j.org_id)
  const canDraft = author && !!d.roadmap && (!prop || ['rejected', 'withdrawn'].includes(prop.status))
  const canAskHelp = has(actor, 'customer', 'prospect') && actor.orgIds.includes(j.org_id) && j.status === 'active'
  const lastReview = prop?.approvals?.[0] as { decision: string; comment: string | null; approver_name: string | null; version: number } | undefined
  return (
    <Shell actor={actor}>
      <div className="container page">
        <header className="page-head">
          <p className="eyebrow"><Link href="/workspace">Overview</Link> / {j.org_name}</p>
          <h1 data-testid="journey-title" className={(j.objective_text ?? '').length > 60 ? 'title-long' : undefined}>{j.objective_text ?? d.objective?.title}</h1>
          <p className="small muted">{d.objective?.title} · started {fmtDate(j.started_at)} · question set {j.question_set_key} v{j.question_set_version}</p>
          {/* The journey's stage is shown once, here; tabs show the status of their own object (proposal, milestone). */}
          {/* M12: labels and explanations come from the objective's journey template (Payload journey-templates). */}
          <ol className="stages" aria-label="Journey stages" data-stage={j.stage} data-template={d.template.key} data-testid="journey-stages">
            {d.stages.map((s) => <li key={s.stage} data-state={s.state} data-stage-key={s.stage} aria-current={s.state === 'current' ? 'step' : undefined} data-testid={s.state === 'current' ? 'journey-stage' : undefined}>{s.label}{s.state === 'current' && <span className="sr-only"> (current stage)</span>}</li>)}
          </ol>
          {(() => { const cur = d.stages.find((s) => s.state === 'current'); return cur?.summary ? <p className="xs dim stage-summary" data-testid="journey-stage-summary">{cur.summary}{cur.owner ? <> · {cur.owner === 'joint' ? 'You and Wigmore work on this together.' : cur.owner === 'customer' ? 'Your team leads this stage.' : 'Wigmore leads this stage.'}</> : null}</p> : null })()}
        </header>
        {(d.notices.length > 0 || d.engagements.length > 0 || canAskHelp) && <div className="stack-sm journey-engage">
          {d.notices.map((n) => <Notice key={n.id} id={n.id} subject={n.subject} body={n.body} ruleId={n.rule_id} />)}
          {d.engagements.map((e) => <Engagement key={e.correlationId} e={e} />)}
          {canAskHelp && <div className="row help-row"><ActionButton url={`/portal-api/journeys/${id}/help`} body={{}} className="btn btn-secondary btn-sm" testId="request-help" done="Help requested. We have told the consultant assigned to your organisation.">Ask a consultant for help</ActionButton><span className="xs dim">Goes to the consultant delegated to your organisation; an email copy only if service email is on.</span></div>}
        </div>}
        <ScrollTabs label="Journey sections">
          {TABS.map(([k, label]) => <Link key={k} href={`/workspace/journeys/${id}?tab=${k}`} aria-current={tab === k ? 'page' : undefined} data-testid={`tab-${k}`} scroll={false}>{label}{k === 'summary' && d.summary.missing.length > 0 && <span className="count">{d.summary.missing.length} open</span>}</Link>)}
        </ScrollTabs>

        {tab === 'summary' && (
          <div className="split">
            <section className="stack" data-testid="summary">
              {GROUPS.filter(([g]) => d.summary.groups[g as keyof typeof d.summary.groups].length).map(([g, label]) => (
                <div key={g} className="summary-group"><h3>{label}</h3><div>{d.summary.groups[g as keyof typeof d.summary.groups].map((r) => (
                  <div key={r.qid} className="answer-row" data-testid={`summary-${r.qid}`}><span className="q">{r.question}</span><span style={{ color: r.state === 'answered' ? 'var(--fg)' : 'var(--warn)' }}>{r.answer}</span>
                    {canContribute(actor) && ['discover', 'recommend', 'validate'].includes(j.stage) ? <Link className="xs dim" href={`/workspace/journeys/${id}/discover?q=${r.qid}`} data-testid={`correct-${r.qid}`}>Correct</Link> : <span />}</div>))}</div></div>))}
              {Object.values(d.summary.groups).every((x) => x.length === 0) && <Empty title="No answers yet" action={<Link className="btn btn-primary" href={`/workspace/journeys/${id}/discover`}>Start discovery</Link>}>The summary fills in as you answer.</Empty>}
            </section>
            <aside className="stack">
              {j.stage === 'discover' && <section className="next-action"><p className="eyebrow">Next step</p><h3>{d.progress.answered ? 'Continue assessment' : 'Start discovery'}</h3><p className="small muted">{d.progress.answered} of {d.progress.total} answered</p><Link className="btn btn-primary btn-sm" href={`/workspace/journeys/${id}/discover`} data-testid="continue-discovery" style={{ marginTop: 10 }}>Continue</Link></section>}
              <section className="callout" data-testid="missing-info"><h4>Missing information</h4>{d.summary.missing.length ? <ul className="ticks">{d.summary.missing.map((m) => <li key={m.qid}>{m.question}{m.required ? '' : ' (optional)'}</li>)}</ul> : <p className="muted">Nothing required is missing.</p>}</section>
              {d.summary.assumptions.length > 0 && <section className="callout info"><h4>Assumptions we will make</h4><ul className="ticks">{d.summary.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></section>}
              {d.summary.readinessGaps.length > 0 && <section className="callout risk" data-testid="readiness-gaps"><h4>Readiness gaps</h4><ul className="ticks">{d.summary.readinessGaps.map((a) => <li key={a}>{a}</li>)}</ul></section>}
            </aside>
          </div>)}

        {tab === 'recommendation' && (!rec ? <Empty title="No recommendation yet" testId="no-recommendation" action={j.stage === 'discover' ? <Link className="btn btn-primary" href={`/workspace/journeys/${id}/discover`}>Finish discovery</Link> : undefined}>A recommendation appears when the required discovery questions are answered.</Empty> : (
          <div className="split" data-testid="recommendation" data-pathway={d.recommendation.pathway_key}>
            <section className="stack-lg">
              <div className="stack-sm"><div className="row"><span className="fictional">Seeded demonstration logic · not ontology-backed</span><Status s={`evidence_${rec.confidence}`} testId="evidence-confidence" /></div>
                <h2 data-testid="recommendation-title">{rec.title}</h2><p className="muted" style={{ maxWidth: 680 }}>{rec.why}</p></div>
              {rec.unresolved?.length > 0 && <div className="callout" data-testid="needs-validation"><h4>A consultant will validate</h4><p>These answers are unknown and affect the plan: {rec.unresolved.join(', ')}.</p></div>}
              <div className="panel"><dl className="kv panel-pad">
                <dt>Prerequisites</dt><dd><ul className="ticks">{rec.prerequisites.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Dependencies</dt><dd>{rec.dependencies.length ? <ul className="ticks">{rec.dependencies.map((x: string) => <li key={x}>{x}</li>)}</ul> : '—'}</dd>
                <dt>Risks</dt><dd>{rec.risks.length ? <ul className="ticks">{rec.risks.map((x: string) => <li key={x}>{x}</li>)}</ul> : '—'}</dd>
                <dt>Expected benefits</dt><dd><ul className="ticks">{rec.benefits.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Next steps</dt><dd><ul className="ticks">{rec.nextSteps.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
              </dl></div>
              {rec.alternatives?.length > 0 && <section><h3 style={{ marginBottom: 8 }}>Alternatives considered</h3><ul className="list panel">{rec.alternatives.map((a: { key: string; title: string; why: string }) => <li key={a.key}><strong>{a.title}</strong><p className="small muted">{a.why}</p></li>)}</ul></section>}
            </section>
            <aside className="stack">
              <section className="panel panel-pad"><p className="eyebrow">Why this pathway</p><ul className="ticks" style={{ marginTop: 6 }}>{rec.explanation.map((e: string) => <li key={e} className="mono xs">{e}</li>)}</ul></section>
              {canDraft && <ActionButton url={`/portal-api/journeys/${id}/proposal`} testId="create-proposal" done="Draft proposal created" navigate={`/workspace/journeys/${id}?tab=proposal`}>{prop ? 'Prepare a new draft proposal' : 'Prepare draft proposal'}</ActionButton>}
            </aside>
          </div>))}

        {tab === 'roadmap' && (!d.roadmap ? <Empty title="No roadmap yet" testId="no-roadmap">The roadmap is generated with the recommendation. If the pathway needs consultant review, it follows that review.</Empty> : (() => { const rm = d.roadmap.body; const total = rm.totalEffortDays || 1; let acc = 0; return (
          <div className="split" data-testid="roadmap">
            <section><div className="section-title"><h2>{rm.title}</h2><span className="meta num">{rm.totalEffortDays} effort days · estimate</span></div>
              <ol className="rail">{rm.stages.map((s: { stage: string; workstream: string; milestones: string[]; effortDays: number; start: string; end: string; dependsOn?: string[] }) => { const left = (acc / total) * 100; acc += s.effortDays; return (
                <li key={s.stage}><span className="when">{fmtDate(s.start)}<br />→ {fmtDate(s.end)}</span>
                  <div><h3>{s.stage}</h3><p className="xs dim mono">{s.workstream}{s.dependsOn?.length ? ` · after ${s.dependsOn.join(', ')}` : ''}</p><ul className="ticks">{s.milestones.map((m) => <li key={m}>{m}</li>)}</ul>
                    <div className="bar-track" aria-hidden="true"><span style={{ left: `${left}%`, width: `${(s.effortDays / total) * 100}%` }} /></div></div>
                  <span className="effort num">{s.effortDays} d</span></li>) })}</ol></section>
            <aside className="stack"><section className="callout"><h4>Estimate, not a commitment</h4><p>Dates assume a start two weeks after approval. They are recalculated when scope is confirmed.</p></section>
              <section className="panel panel-pad"><p className="eyebrow">Dependencies</p><ul className="ticks">{rm.dependencies.map((x: string) => <li key={x}>{x}</li>)}</ul></section></aside>
          </div>) })())}

        {tab === 'proposal' && (!prop ? <Empty title="No proposal yet" testId="no-proposal" action={canDraft ? <ActionButton url={`/portal-api/journeys/${id}/proposal`} testId="create-proposal" done="Draft proposal created">Prepare draft proposal</ActionButton> : undefined}>A draft proposal is prepared from the recommendation and roadmap. It has no commercial effect until an authorised approver approves a version.</Empty> : (
          <div className="split" data-testid="proposal" data-status={prop.status}>
            <section className="stack-lg">
              <div className="row-between"><h2>Proposal · version {prop.current_version}</h2><Status s={prop.status} testId="proposal-status" /></div>
              {['changes_requested', 'rejected'].includes(prop.status) && lastReview && lastReview.decision === prop.status && <div className={`callout ${prop.status === 'rejected' ? 'risk' : ''}`} data-testid="review-outcome"><h4>{prop.status === 'rejected' ? `Declined by commercial review (version ${lastReview.version})` : `Returned for changes (version ${lastReview.version})`}</h4><p>{lastReview.comment}</p><p className="xs dim" style={{ marginTop: 6 }}>{prop.status === 'rejected' ? 'This proposal is closed and kept unchanged. A new draft can be prepared from the recommendation.' : 'Revising creates a new version; the reviewed version stays unchanged in the history.'}</p></div>}
              {prop.status === 'withdrawn' && <div className="callout" data-testid="review-outcome"><h4>Withdrawn by the author</h4><p>This proposal is closed and kept unchanged. A new draft can be prepared from the recommendation.</p></div>}
              <div className="panel"><dl className="kv panel-pad">
                <dt>Customer objective</dt><dd>{v.body.objective}</dd><dt>Pathway</dt><dd>{v.body.pathway}</dd>
                <dt>Confirmed scope</dt><dd><ul className="ticks">{v.body.scope.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Proposed activities</dt><dd><ul className="ticks">{v.body.activities.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Assumptions</dt><dd><ul className="ticks" data-testid="proposal-assumptions">{v.body.assumptions.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Exclusions</dt><dd><ul className="ticks">{v.body.exclusions.map((x: string) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>Estimated timeline</dt><dd className="num">{fmtDate(v.body.timeline.start)} → {fmtDate(v.body.timeline.end)} · {v.body.timeline.totalEffortDays} effort days</dd>
              </dl></div>
              {v.body.pricing && <section data-testid="pricing"><div className="section-title"><h3>Draft pricing</h3><span className="fictional" data-testid="fictional-pricing">{v.body.pricing.label}</span></div>
                <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Draft pricing table"><table className="table"><thead><tr><th>Activity</th><th>Days</th><th>Day rate</th><th>Total</th></tr></thead><tbody>
                  {v.body.pricing.lines.map((l: { activity: string; days: number; dayRateEur: number; totalEur: number }) => <tr key={l.activity}><td>{l.activity}</td><td className="num">{l.days}</td><td className="num">€{l.dayRateEur.toLocaleString('en-GB')}</td><td className="num">€{l.totalEur.toLocaleString('en-GB')}</td></tr>)}
                  <tr><td><strong>Total (fictional)</strong></td><td /><td /><td className="num"><strong>€{v.body.pricing.totalEur.toLocaleString('en-GB')}</strong></td></tr></tbody></table></div></section>}
            </section>
            <aside className="stack">
              <section className="panel panel-pad stack-sm"><p className="eyebrow">Commercial approval</p>
                <p className="small muted">Draft → Commercial review → Authorised approval → Approved version → Accepted. Review can also return a version for changes or decline it.</p>
                {prop.approved_version && <p className="small" data-testid="approved-version">Approved version: v{prop.approved_version}</p>}
                {author && prop.status === 'draft' && <ActionButton url={`/portal-api/proposals/${prop.id}`} body={{ action: 'submit' }} testId="submit-proposal" done="Submitted for commercial review">Submit for commercial review</ActionButton>}
                {has(actor, 'customer', 'prospect') && prop.status === 'approved' && actor.orgIds.includes(j.org_id) && <ActionButton url={`/portal-api/proposals/${prop.id}`} body={{ action: 'accept' }} testId="accept-proposal" done="Proposal accepted. Delivery is set up.">Accept approved proposal</ActionButton>}
                {has(actor, 'approver') && prop.status === 'in_review' && <Link className="btn btn-secondary btn-sm" href={`/internal/proposals/${prop.id}`} data-testid="open-review">Open review</Link>}
                {author && ['draft', 'in_review', 'changes_requested'].includes(prop.status) && <ActionButton className="btn btn-danger btn-sm" url={`/portal-api/proposals/${prop.id}`} body={{ action: 'withdraw' }} testId="withdraw-proposal" done="Proposal withdrawn" confirmText="Withdraw this proposal? It is kept unchanged in the history; you can prepare a new draft later.">Withdraw proposal</ActionButton>}
                {canDraft && <ActionButton className="btn btn-secondary btn-sm" url={`/portal-api/journeys/${id}/proposal`} testId="create-proposal" done="New draft proposal created">Prepare a new draft proposal</ActionButton>}
              </section>
              {author && ['draft', 'changes_requested'].includes(prop.status) && <section className="panel panel-pad"><ProposalEditor proposalId={prop.id} assumptions={v.body.assumptions} /></section>}
              <section className="panel"><div className="panel-head"><h3>History</h3></div><ul className="list">
                {prop.approvals.map((a: { id: number; decision: string; version: number; approver_name: string; at: string; comment: string | null }) => <li key={`a${a.id}`}><div className="row-between history-row"><span className="small">{a.approver_name ?? 'Approver'} · {a.decision === 'approved' ? 'approved' : a.decision === 'rejected' ? 'declined' : 'requested changes'} v{a.version}</span><span className="xs dim mono">{ago(a.at)}</span></div>{a.comment && <p className="xs muted">{a.comment}</p>}</li>)}
                {prop.versions.map((x: { version: number; author: string; created_at: string; approved: boolean }) => <li key={`v${x.version}`} className="row-between history-row"><span className="small">v{x.version} by {x.author ?? '—'}{x.approved ? ' · approved' : ''}</span><span className="xs dim mono">{ago(x.created_at)}</span></li>)}
              </ul></section>
            </aside>
            {prop.status === 'in_review' && has(actor, 'approver') && <section style={{ gridColumn: '1 / -1' }}><ReviewForm proposalId={prop.id} fingerprint={v.fingerprint} /></section>}
          </div>))}

        {tab === 'delivery' && (d.milestones.length === 0 && d.outcomes.length === 0 ? <Empty title="Delivery starts after acceptance" testId="no-delivery">Milestones and outcome tracking appear once an approved proposal is accepted.</Empty> : (
          <div className="stack-lg" data-testid="delivery">
            <section><div className="section-title"><h2>Milestones</h2></div>
              <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Milestones table"><table className="table"><thead><tr><th>Milestone</th><th>Workstream</th><th>Owner</th><th>Due</th><th>Status</th>{has(actor, 'consultant') && <th><span className="sr-only">Update</span></th>}</tr></thead><tbody>
                {d.milestones.map((m: { id: string; title: string; workstream: string; owner_side: string; due_date: string; status: string }) => { const late = m.status !== 'done' && new Date(m.due_date) < new Date(new Date().toDateString()); return (
                  <tr key={m.id} data-testid={`milestone-${m.id}`}><td>{m.title}</td><td className="muted">{m.workstream}</td><td className="muted">{ownerLabel(m.owner_side)}</td><td className="num">{fmtDate(m.due_date)}</td><td><Status s={late && m.status !== 'delayed' ? 'delayed' : m.status} /></td>
                    {has(actor, 'consultant') && <td>{m.status !== 'done' && <div className="row" style={{ gap: 4 }}><ActionButton className="btn btn-ghost btn-sm" url={`/portal-api/milestones/${m.id}`} body={{ status: 'done' }} testId={`ms-done-${m.id}`} done="Milestone completed">Done</ActionButton>{m.status !== 'delayed' && <ActionButton className="btn btn-ghost btn-sm" url={`/portal-api/milestones/${m.id}`} body={{ status: 'delayed' }} testId={`ms-delay-${m.id}`} done="Marked delayed; the consultant team is notified">Delayed</ActionButton>}</div>}</td>}</tr>) })}
              </tbody></table></div></section>
            <section><div className="section-title"><h2>Outcomes and evidence</h2></div>
              <ul className="list panel">{d.outcomes.map((o: any) => { const oi = { baseline: +o.baseline, target: +o.target, actual: o.actual === null ? null : +o.actual, direction: o.direction, periodEnd: o.period_end }; const pr = outcomeProgress(oi); const sc = outcomeScale(oi); return (
                <li key={o.id} data-testid={`outcome-${o.id}`} className="stack-sm">
                  <div className="row-between"><h3>{o.metric}</h3><span className="row">{o.is_demo && <span className="fictional">Demo data · not a customer result</span>}<Status s={sc.exceeded ? 'exceeded' : pr.status} testId={`outcome-status-${o.id}`} /></span></div>
                  <OutcomeMeter testId={`outcome-meter-${o.id}`} scale={sc} baseline={withUnit(+o.baseline, o.unit)} target={withUnit(+o.target, o.unit)} actual={o.actual === null ? null : withUnit(+o.actual, o.unit)} />
                  <p className="xs dim">Measurement period {fmtDate(o.period_start)} → {fmtDate(o.period_end)}</p>
                  {(() => { const rd = outcomeReadings({ target: +o.target, direction: o.direction, verified_version: o.verified_version }, o.history); const lastReturn = o.status === 'returned' ? o.history[0]?.reviews.filter((r: { decision: string }) => r.decision === 'returned').at(-1) : null; return (<>
                    <div className="outcome-readings" data-testid={`outcome-readings-${o.id}`} data-state={o.status} data-direction={o.direction}>
                      <div><span className="eyebrow">Verification</span><Status s={`ov_${o.status}`} testId={`outcome-verification-status-${o.id}`} /><span className="xs dim">{o.direction === 'decrease' ? 'Lower is better' : 'Higher is better'}</span></div>
                      <div data-testid={`outcome-self-reported-${o.id}`} data-achievement={rd.selfReported?.achievement ?? 'not_measured'}><span className="eyebrow">Self-reported</span>{rd.selfReported ? <span className="num">{withUnit(rd.selfReported.actual, o.unit)} <span className="xs dim">v{rd.selfReported.version} · {ACHIEVED[rd.selfReported.achievement]}</span></span> : <span className="xs dim">No result yet</span>}</div>
                      <div data-testid={`outcome-verified-${o.id}`} data-achievement={rd.verified?.achievement ?? 'none'}><span className="eyebrow">Verified</span>{rd.verified ? <span className="num">{withUnit(rd.verified.actual, o.unit)} <span className="xs dim">v{rd.verified.version} · {ACHIEVED[rd.verified.achievement]}{rd.verified.current ? '' : ' · a newer result is not verified yet'}</span></span> : <span className="xs dim">Not verified yet</span>}</div>
                    </div>
                    {lastReturn && <div className="callout" data-testid={`outcome-returned-${o.id}`}><h4>Returned by {lastReturn.by ?? 'the reviewer'}</h4><p>{lastReturn.reason}</p><p className="xs dim" style={{ marginTop: 6 }}>Record a revised result; this version stays in the history.</p></div>}
                    {o.history.length > 0 && <details className="why-details" data-testid={`outcome-history-${o.id}`}><summary className="xs">History ({o.history.length} {o.history.length === 1 ? 'version' : 'versions'})</summary><ol className="list outcome-history">
                      {o.history.map((h: { version: number; actual: number; source: string; by: string | null; at: string; evidence: { source: string; by: string | null; at: string }[]; reviews: { decision: string; by: string | null; reason: string | null; at: string }[] }) => <li key={h.version} data-testid={`outcome-v${h.version}-${o.id}`}>
                        <p className="small"><strong>v{h.version}</strong> · {withUnit(h.actual, o.unit)} · {h.source} · {h.by ?? '—'} · {fmtDate(h.at)}</p>
                        {h.evidence.map((e, i) => <p key={`e${i}`} className="xs muted">Evidence: {e.source} · {e.by ?? '—'} · {fmtDate(e.at)}</p>)}
                        {h.reviews.map((r, i) => <p key={`r${i}`} className="xs" data-decision={r.decision}>{r.decision === 'verified' ? 'Verified' : 'Returned'} by {r.by ?? '—'} · {fmtDate(r.at)}{r.reason ? ` · “${r.reason}”` : ''}</p>)}
                      </li>)}</ol></details>}
                    <OutcomeVerification outcomeId={o.id} version={o.current_version} status={o.status} contributor={o.caps.contributor} canReview={o.caps.reviewer} selfAuthored={o.caps.authored} />
                  </>) })()}
                  {o.caps.contributor && <OutcomeForm outcomeId={o.id} />}
                </li>) })}</ul></section>
          </div>))}

        {tab === 'activity' && (
          <div className="stack-lg" data-testid="activity">
            <section><div className="section-title"><h2>Decision log</h2><span className="meta">rule · version · outcome · correlation</span></div>
              {d.decisions.length === 0 ? <p className="small muted">No decisions recorded yet.</p> : <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Decision log table"><table className="table" data-testid="decision-log"><thead><tr><th>When</th><th>Trigger</th><th>Rule</th><th>Outcome</th><th>Reason</th></tr></thead><tbody>
                {d.decisions.map((x: any) => <tr key={x.correlation_id}><td className="mono xs">{ago(x.at)}</td><td className="mono xs">{x.trigger}</td><td className="mono xs">{x.rule_id ? `${x.rule_id} v${x.rule_version}` : 'default'}</td><td><Status s={x.outcome === 'selected' ? 'done' : x.outcome === 'fallback' ? 'changes_requested' : 'draft'} /></td><td className="xs muted">{x.reason?.reason}</td></tr>)}
              </tbody></table></div>}</section>
            <section><div className="section-title"><h2>Answer revisions</h2></div>
              {d.revisions.length === 0 ? <p className="small muted">No answers yet.</p> : <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Answer revisions table"><table className="table" data-testid="revisions"><thead><tr><th>Question</th><th>Revision</th><th>State</th><th>By</th><th>When</th></tr></thead><tbody>
                {d.revisions.slice(0, 40).map((r: any, i: number) => <tr key={i}><td className="mono xs">{r.qid}</td><td className="num">{r.revision}</td><td className="xs">{r.state}</td><td className="xs muted">{r.by ?? '—'}</td><td className="mono xs">{ago(r.changed_at)}</td></tr>)}
              </tbody></table></div>}</section>
          </div>)}
      </div>
    </Shell>
  )
}
