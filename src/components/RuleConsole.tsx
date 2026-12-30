'use client'
/** Rule console: edit as draft → simulate with SYNTHETIC context → publish → disable / roll back (board 17). */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'

type R = { ruleId: string; name: string; version: number; status: string; trigger: string; priority: number; action: { type: string; label?: string }; channel: string }
type Row = { id: number; draft: R; published: R | null; hasUnpublished: boolean }
const PRESETS: Record<string, { label: string; detail: string; trigger: string; ctx: Record<string, unknown>; answers: Record<string, unknown> }> = {
  'returning-customer': { label: 'Returning customer', detail: 'portal_visit · customer · one journey, assessment incomplete', trigger: 'portal_visit', ctx: { roles: ['customer'], activeJourneys: 1, incompleteDiscovery: true, objectiveKeys: ['improve-education'] }, answers: {} },
  'retention-customer': { label: 'Retention customer', detail: 'portal_visit · customer · active reduce-churn journey', trigger: 'portal_visit', ctx: { roles: ['customer'], activeJourneys: 1, incompleteDiscovery: false, objectiveKeys: ['reduce-churn'] }, answers: {} },
  'prospect-first-visit': { label: 'Prospect, first visit', detail: 'portal_visit · prospect · no journeys yet', trigger: 'portal_visit', ctx: { roles: ['prospect'], activeJourneys: 0, objectiveKeys: [] }, answers: {} },
  'skilljar-answer': { label: 'LMS answer: Skilljar', detail: 'answer_saved · lms_status = skilljar', trigger: 'answer_saved', ctx: { roles: ['customer'] }, answers: { lms_status: { state: 'answered', value: 'skilljar' } } },
  'unknown-lms': { label: 'LMS answer: unknown', detail: 'answer_saved · lms_status unknown (fallback path)', trigger: 'answer_saved', ctx: { roles: ['customer'] }, answers: { lms_status: { state: 'unknown', value: null } } },
}

export function RuleConsole({ rows }: { rows: Row[] }) {
  const router = useRouter()
  const [preset, setPreset] = useState('retention-customer')
  const [drafts, setDrafts] = useState(true)
  const [result, setResult] = useState<any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  async function run() {
    const p = PRESETS[preset]
    setBusy('sim'); const r = await postJSON('/portal-api/rules/simulate', { trigger: p.trigger, ctx: p.ctx, answers: p.answers, includeDrafts: drafts }); setBusy(null)
    if (!r.ok) { toast(r.data.error ?? 'Simulation failed', 'err'); return }
    setResult(r.data)
  }
  async function act(ruleId: string, body: Record<string, unknown>, msg: string) {
    setBusy(`${ruleId}:${body.action}`); const r = await postJSON(`/portal-api/rules/${ruleId}`, body); setBusy(null)
    if (!r.ok) { toast(r.data.error ?? 'Not saved', 'err'); return }
    toast(msg); router.refresh()
  }
  return (
    <div className="split">
      <section className="panel table-wrap" tabIndex={0} role="region" aria-label="Personalisation rules table">
        <table className="table rule-table" data-testid="rule-table"><thead><tr><th>Rule · trigger</th><th>Priority</th><th>Published</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
          {rows.map(({ draft: d, published: p, hasUnpublished }) => (
            <tr key={d.ruleId} data-testid={`rule-${d.ruleId}`}>
              <td className="rule-name" data-testid={`rule-name-${d.ruleId}`}><strong>{d.name}</strong><span className="rule-meta"><span className="mono">{d.ruleId}</span> · <span className="mono">{d.trigger}</span></span></td>
              <td><PriorityEdit value={d.priority} onSave={(n) => act(d.ruleId, { action: 'save_draft', priority: n }, 'Saved as draft: simulate, then publish')} testId={`priority-${d.ruleId}`} /></td>
              <td className="num">{p ? `v${p.version}` : '—'}</td>
              <td><span className={`status ${d.status === 'disabled' ? 'st-risk' : hasUnpublished ? 'st-warn' : 'st-ok'}`} data-testid={`rule-status-${d.ruleId}`}>{d.status === 'disabled' ? 'Disabled' : hasUnpublished ? 'Draft changes' : 'Published'}</span></td>
              <td><div className="rule-actions">
                {hasUnpublished && <button className="btn btn-primary btn-sm" data-testid={`publish-${d.ruleId}`} data-loading={busy === `${d.ruleId}:publish`} onClick={() => act(d.ruleId, { action: 'publish' }, 'Published as a new version')}>Publish</button>}
                {d.status !== 'disabled' && p && <button className="btn btn-ghost btn-sm" data-testid={`disable-${d.ruleId}`} onClick={() => act(d.ruleId, { action: 'disable' }, 'Rule disabled')}>Disable</button>}
                {d.status === 'disabled' && <button className="btn btn-ghost btn-sm" data-testid={`enable-${d.ruleId}`} onClick={() => act(d.ruleId, { action: 'enable' }, 'Rule enabled')}>Enable</button>}
                {p && p.version > 1 && <button className="btn btn-ghost btn-sm" data-testid={`rollback-${d.ruleId}`} onClick={() => act(d.ruleId, { action: 'rollback' }, 'Previous version restored as a new version')}>Roll back</button>}
              </div></td>
            </tr>))}
        </tbody></table>
      </section>
      <aside className="stack">
        <section className="panel panel-pad stack-sm" data-testid="simulator"><p className="eyebrow">Simulate · synthetic context only</p>
          <label htmlFor="preset" className="small muted">Scenario</label>
          <select id="preset" className="select" value={preset} onChange={(e) => setPreset(e.target.value)} data-testid="sim-preset" aria-describedby="preset-detail">{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select>
          <p id="preset-detail" className="xs dim mono" data-testid="sim-preset-detail">{PRESETS[preset].detail}</p>
          <label className="row small"><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} data-testid="sim-drafts" /> Include unpublished drafts</label>
          <button className="btn btn-primary btn-sm" onClick={run} data-loading={busy === 'sim'} data-testid="sim-run">Run simulation</button>
        </section>
        {result && <section className="panel panel-pad stack-sm" data-testid="sim-result" data-rule={result.rule?.ruleId ?? 'default'} aria-live="polite">
          <p className="eyebrow">Selected</p><h3>{result.action?.label ?? '—'}</h3>
          <p className="xs mono dim">{result.rule ? `${result.rule.ruleId} ${result.rule.version ? `v${result.rule.version}` : '(unpublished draft)'}` : 'neutral default'} · {result.outcome}</p>
          <ul className="ticks">{result.evaluated.map((e: any) => <li key={e.ruleId} className="xs"><span className="mono">{e.ruleId}</span> · {e.eligible ? 'eligible' : e.reason}</li>)}</ul>
        </section>}
      </aside>
    </div>
  )
}
function PriorityEdit({ value, onSave, testId }: { value: number; onSave: (n: number) => void; testId: string }) {
  const [v, setV] = useState(String(value))
  return <form className="row" style={{ gap: 4, flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); const n = Number(v); if (Number.isInteger(n) && n >= 0 && n <= 1000) onSave(n); else toast('Priority must be a whole number from 0 to 1000', 'err') }}>
    <label className="sr-only" htmlFor={testId}>Priority</label><input id={testId} className="input num" style={{ width: 64, height: 32 }} value={v} onChange={(e) => setV(e.target.value)} data-testid={testId} inputMode="numeric" />
    {v !== String(value) && <button className="btn btn-secondary btn-sm" data-testid={`${testId}-save`}>Save</button>}</form>
}
