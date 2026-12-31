import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { Shell } from '@/components/Shell'
import { ago, eventLabel, Status, stageLabel } from '@/components/ui'
import { TRIGGERS } from '@/engine/decision'
import { evidence, evidenceChain } from '@/portal/engagement'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Decision evidence' }
type SP = { rule?: string; trigger?: string; outcome?: string; event?: string; days?: string }
const OUTCOMES = ['selected', 'fallback', 'default', 'simulated']
const OUTCOME_TONE: Record<string, string> = { selected: 'st-ok', fallback: 'st-warn', simulated: 'st-info' }
const SHOW = 50
const EVENTS = [['impression', 'Impressions'], ['clicked', 'Interactions'], ['dismissed', 'Dismissals'], ['completed', 'Completions']] as const
/** Wide enough for its longest option (ch over-estimates lowercase), so no option is cut off in the closed control. */
const fit = (opts: string[]) => ({ width: `calc(${Math.max(12, ...opts.map((o) => o.length))}ch + 84px)` })
const clean = (x: string | undefined, max = 80) => (x && /^[a-z0-9_.:-]{1,80}$/i.test(x) ? x.slice(0, max) : undefined)

/**
 * Evidence view (M10, requirement 6): decision reasons, rule versions, impressions, interactions, dismissals and
 * completions per decision, with filters. Internal and admin personas only; every row comes through the actor's RLS
 * scope, so it is tenant-safe by construction (an administrator sees only their own organisation-less simulations).
 */
export default async function Evidence({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/internal/evidence')
  if (!has(actor, 'consultant', 'approver', 'gainsight_ae', 'experience_admin')) redirect('/workspace')
  const sp = await searchParams
  const f = { ruleId: clean(sp.rule), trigger: TRIGGERS.includes(sp.trigger as never) ? sp.trigger : undefined, outcome: OUTCOMES.includes(sp.outcome ?? '') ? sp.outcome : undefined, event: EVENTS.some(([k]) => k === sp.event) ? sp.event : undefined, days: Number(sp.days) > 0 ? Math.min(Number(sp.days), 400) : 30 }
  const [e, chain] = [await evidence(actor, f), await evidenceChain(actor, { days: f.days })]
  const rep = chain.report
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—')
  const reasonOf = (r: { reason: { reason?: string; evaluated?: { ruleId: string; eligible: boolean; reason: string; checks?: { test: string; pass: boolean }[] }[] } }, ruleId: string | null) => {
    const ev = r.reason?.evaluated?.find((x) => x.ruleId === ruleId)
    return { summary: r.reason?.reason ?? '', checks: ev?.checks ?? [], considered: r.reason?.evaluated?.length ?? 0, ineligible: (r.reason?.evaluated ?? []).filter((x) => !x.eligible).slice(0, 6) }
  }
  return (
    <Shell actor={actor} current="/internal/evidence">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Personalisation evidence · your scope only</p><h1>Decision evidence</h1>
          <p className="lead">Every decision with its rule version and reasons, and what happened next: impressions, interactions, dismissals and completions, joined by correlation id. You see only organisations you are assigned to{has(actor, 'experience_admin') ? '; as an administrator, only your own simulations' : ''}.</p></header>
        <form className="panel panel-pad filters" method="get" data-testid="evidence-filters" aria-label="Filter decisions">
          <label>Rule<select name="rule" defaultValue={f.ruleId ?? ''} className="select" style={fit(['Any rule', ...e.ruleIds])} data-testid="filter-rule"><option value="">Any rule</option>{e.ruleIds.map((r) => <option key={r} value={r}>{r}</option>)}</select></label>
          <label>Trigger<select name="trigger" defaultValue={f.trigger ?? ''} className="select" style={fit(['Any trigger', ...TRIGGERS])} data-testid="filter-trigger"><option value="">Any trigger</option>{TRIGGERS.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          <label>Outcome<select name="outcome" defaultValue={f.outcome ?? ''} className="select" style={fit(['Any outcome', ...OUTCOMES])} data-testid="filter-outcome"><option value="">Any outcome</option>{OUTCOMES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          <label>Engagement<select name="event" defaultValue={f.event ?? ''} className="select" style={fit(['Any', ...EVENTS.map(([, l]) => l)])} data-testid="filter-event"><option value="">Any</option>{EVENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Days<select name="days" defaultValue={String(f.days)} className="select" style={fit(['400'])} data-testid="filter-days">{[1, 7, 30, 90, 400].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
          <div className="row filter-actions"><button className="btn btn-primary" data-testid="filter-apply">Apply</button><Link className="btn btn-ghost" href="/internal/evidence" data-testid="filter-reset">Reset</Link></div>
        </form>
        <dl className="evidence-totals" data-testid="evidence-totals">
          {([['Decisions', e.totals.decisions], ['Impressions', e.totals.impressions], ['Interactions', e.totals.clicks], ['Dismissals', e.totals.dismissals], ['Completions', e.totals.completions], ['Deliveries', e.totals.deliveries]] as const).map(([k, n]) =>
            <div key={k} data-testid={`total-${k.toLowerCase()}`} data-value={n}><dt>{k}</dt><dd className="num">{n}</dd></div>)}
        </dl>
        <section aria-labelledby="dec-h" className="stack"><h2 id="dec-h" className="section-h">Decisions</h2>
          {e.rows.length === 0 ? <p className="small muted" data-testid="evidence-empty">No decisions match these filters in your scope.</p> :
          <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Decisions table"><table className="table evidence-table" data-testid="evidence-table"><thead><tr><th>When · trigger</th><th>Rule · version</th><th>Outcome and reasons</th><th>Journey</th><th className="num">Shown</th><th className="num">Clicked</th><th className="num">Dismissed</th><th className="num">Completed</th></tr></thead><tbody>
            {e.rows.slice(0, SHOW).map((r) => { const why = reasonOf(r, r.rule_id); return (
              <tr key={r.correlation_id} data-testid={`evidence-${r.correlation_id}`} data-rule={r.rule_id ?? 'default'} data-impressions={r.impressions} data-clicks={r.clicks} data-dismissals={r.dismissals} data-completions={r.completions}>
                <td data-label="When · trigger"><span className="xs dim mono">{ago(r.at)}</span><span className="mono xs" style={{ display: 'block' }}>{r.trigger}</span></td>
                <td data-label="Rule · version">{r.rule_id ? <><span className="mono xs">{r.rule_id}</span><span className="xs dim" style={{ display: 'block' }}>v{r.rule_version}</span></> : <span className="xs dim">neutral default</span>}</td>
                <td data-label="Outcome and reasons"><span className={`status ${OUTCOME_TONE[r.outcome] ?? ''}`}>{r.outcome}</span>
                  <details className="why-details"><summary className="xs">Why ({why.considered} {why.considered === 1 ? 'rule' : 'rules'} considered)</summary><p className="xs muted">{why.summary}</p>
                    {why.checks.length > 0 && <ul className="checks">{why.checks.map((c, i) => <li key={i} className="xs" data-pass={c.pass}><span aria-hidden="true">{c.pass ? '✓' : '✕'}</span> {c.test}<span className="sr-only">{c.pass ? ' passed' : ' failed'}</span></li>)}</ul>}
                    {why.ineligible.length > 0 && <ul className="checks">{why.ineligible.map((x) => <li key={x.ruleId} className="xs" data-pass="false"><span aria-hidden="true">✕</span> <span className="mono">{x.ruleId}</span>: {x.reason}</li>)}</ul>}</details></td>
                <td className="xs" data-label="Journey">{r.journey_id ? <><span>{r.org_name}</span><span className="dim" style={{ display: 'block' }}>{r.objective_key} · {stageLabel(r.journey_stage)}</span></> : <span className="dim">no journey</span>}</td>
                <td className="num" data-label="Shown">{r.impressions}</td><td className="num" data-label="Clicked">{r.clicks}</td><td className="num" data-label="Dismissed">{r.dismissals}</td><td className="num" data-label="Completed">{r.completions}</td>
              </tr>) })}
          </tbody></table></div>}
          {e.rows.length > SHOW && <p className="xs dim" data-testid="evidence-truncated">Showing the latest {SHOW} of {e.rows.length} decisions. Narrow the filters to see older ones.</p>}
        </section>
        <section aria-labelledby="chain-h" className="stack" style={{ marginTop: 'var(--s-6)' }} data-testid="chain">
          <div className="section-title"><h2 id="chain-h" className="section-h">Engagement to outcome</h2><span className="status st-warn" data-testid="association-label">Observed association, not causal attribution</span></div>
          <p className="small muted" style={{ maxWidth: 760 }}>Each row follows one decision: the event that triggered it, the rule evaluation, whether the engagement was shown and used, then what happened on that journey afterwards: progression, a measured result and a verified result. Later events are not proof that the engagement caused them. Last {chain.days} days, your scope only.</p>
          <dl className="evidence-totals chain-report" data-testid="chain-report">
            {([['eligible', 'Eligible', rep.eligible, 'decisions where a rule was eligible and selected'], ['shown', 'Impressions', rep.shown, `eligible decisions shown at least once (${pct(rep.shown, rep.eligible)} of eligible; ${rep.impressions} impressions)`],
              ['interacted', 'Interactions', rep.interacted, `shown decisions clicked or completed (${pct(rep.interacted, rep.shown)} of shown)`], ['dismissed', 'Dismissals', rep.dismissed, `shown decisions dismissed (${pct(rep.dismissed, rep.shown)} of shown)`],
              ['completed', 'Completions', rep.completed, `shown decisions completed (${pct(rep.completed, rep.shown)} of shown)`], ['verified', 'Verified outcomes', rep.journeysVerified, `journeys with a shown engagement and a later verified result (${pct(rep.journeysVerified, rep.journeysShown)} of ${rep.journeysShown} journeys shown)`]] as const).map(([k, label, n, def]) =>
              <div key={k} data-testid={`chain-${k}`} data-value={n}><dt>{label}</dt><dd className="num">{n}</dd><dd className="xs dim chain-def">{def}</dd></div>)}
          </dl>
          <p className="xs dim" data-testid="chain-denominators">Denominators: impressions over eligible decisions; interactions, dismissals and completions over shown decisions; verified outcomes over distinct journeys with a shown engagement ({rep.journeysProgressed} of them progressed, {rep.journeysMeasured} recorded a result afterwards).</p>
          {chain.rows.length === 0 ? <p className="small muted" data-testid="chain-empty">No eligible decisions on journeys in your scope for this period.</p> :
          <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Engagement to outcome table"><table className="table evidence-table" data-testid="chain-table"><thead><tr><th>Event · rule</th><th>Journey</th><th>Engagement</th><th>Journey progression</th><th>Measured outcome</th><th>Verification</th></tr></thead><tbody>
            {chain.rows.slice(0, SHOW).map((r) => (
              <tr key={r.correlation_id} data-testid={`chain-${r.correlation_id}`} data-rule={r.rule_id} data-impressions={r.impressions} data-clicks={r.clicks} data-progression={r.progression.join(',')} data-measured={r.measured} data-verified={r.verified}>
                <td data-label="Event · rule"><span className="mono xs">{r.trigger}</span><span className="xs dim" style={{ display: 'block' }}>{r.rule_id} v{r.rule_version} · {r.outcome} · {ago(r.at)}</span></td>
                <td className="xs" data-label="Journey">{r.org_name ?? 'Shared journey'}<span className="dim" style={{ display: 'block' }}>{r.objective_key}</span></td>
                <td className="xs" data-label="Engagement">{r.impressions ? `shown ${r.impressions}` : 'not shown'}{r.clicks ? ` · clicked ${r.clicks}` : ''}{r.dismissals ? ` · dismissed` : ''}{r.completions ? ` · completed` : ''}</td>
                <td className="xs" data-label="Journey progression">{r.progression.length ? r.progression.map(eventLabel).join(' → ') : <span className="dim">none after</span>}</td>
                <td className="xs num" data-label="Measured outcome">{r.measured ? `${r.measured} result${r.measured === 1 ? '' : 's'}` : <span className="dim">none after</span>}</td>
                <td className="xs" data-label="Verification">{r.verified ? <Status s="ov_verified" /> : <span className="dim">not verified</span>}</td>
              </tr>))}
          </tbody></table></div>}
        </section>
        <section aria-labelledby="del-h" className="stack" style={{ marginTop: 'var(--s-6)' }}><h2 id="del-h" className="section-h">Channel deliveries</h2>
          {e.deliveries.length === 0 ? <p className="small muted">No deliveries in your scope.</p> :
          <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Deliveries table"><table className="table" data-testid="deliveries-table"><thead><tr><th>When</th><th>Channel</th><th>Template · rule</th><th>Status and reason</th></tr></thead><tbody>
            {e.deliveries.map((x, i) => <tr key={i} data-channel={x.channel} data-status={x.status}><td className="xs dim mono">{ago(x.created_at)}</td><td className="mono xs">{x.channel}</td><td className="xs"><span className="mono">{x.template_key}</span>{x.rule_id && <span className="dim" style={{ display: 'block' }}>{x.rule_id} v{x.rule_version}</span>}</td><td><Status s={x.status} /> <span className="xs muted">{x.reason ?? ''}</span></td></tr>)}
          </tbody></table></div>}
        </section>
      </div>
    </Shell>
  )
}
