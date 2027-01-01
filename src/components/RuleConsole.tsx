'use client'
/** Rule console: edit as draft → simulate with SYNTHETIC context → publish → disable / roll back (board 17). */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'
import { PLACEMENTS, TRIGGERS } from '../engine/decision'

const TRIGGER_OPTIONS: readonly string[] = TRIGGERS
const PLACEMENT_OPTIONS: readonly string[] = PLACEMENTS

type R = { ruleId: string; name: string; version: number; status: string; trigger: string; priority: number; action: { type: string; label?: string }; channel: string }
type Row = { id: number; draft: R; published: R | null; hasUnpublished: boolean }
type Preset = { label: string; detail: string; trigger: string; placement?: string; ctx: Record<string, unknown>; answers: Record<string, unknown>; exposure?: Record<string, { selectedAt: string[]; impressions: number; dismissed: boolean }> }
const PRESETS: Record<string, Preset> = {
  'returning-customer': { label: 'Returning customer', detail: 'portal_visit · next_action · customer · assessment incomplete', trigger: 'portal_visit', placement: 'next_action', ctx: { roles: ['customer'], activeJourneys: 1, incompleteDiscovery: true, objectiveKeys: ['improve-education'] }, answers: {} },
  'retention-customer': { label: 'Retention customer', detail: 'portal_visit · content · customer · active reduce-churn journey', trigger: 'portal_visit', placement: 'content', ctx: { roles: ['customer'], activeJourneys: 1, incompleteDiscovery: false, objectiveKeys: ['reduce-churn'] }, answers: {} },
  'prospect-first-visit': { label: 'Prospect, first visit', detail: 'portal_visit · next_action · prospect · no journeys yet', trigger: 'portal_visit', placement: 'next_action', ctx: { roles: ['prospect'], activeJourneys: 0, objectiveKeys: [] }, answers: {} },
  'skilljar-answer': { label: 'LMS answer: Skilljar', detail: 'answer_saved · content · lms_status = skilljar', trigger: 'answer_saved', placement: 'content', ctx: { roles: ['customer'] }, answers: { lms_status: { state: 'answered', value: 'skilljar' } } },
  'unknown-lms': { label: 'LMS answer: unknown', detail: 'answer_saved · content · lms_status unknown (fallback path)', trigger: 'answer_saved', placement: 'content', ctx: { roles: ['customer'] }, answers: { lms_status: { state: 'unknown', value: null } } },
  'web-consented': { label: 'Consented interest', detail: 'portal_visit · card · customer · performance consent · viewed migration', trigger: 'portal_visit', placement: 'card', ctx: { roles: ['customer'], view: 'overview', consentPerformance: true, recentAssets: ['objective_migrate-platform'], returningVisit: true, existingCustomer: true }, answers: {} },
  'web-no-consent': { label: 'Same, no consent', detail: 'portal_visit · card · customer · no consent: behaviour ignored', trigger: 'portal_visit', placement: 'card', ctx: { roles: ['customer'], view: 'overview', consentPerformance: false, recentAssets: [], returningVisit: false, existingCustomer: true }, answers: {} },
  'dismissed-banner': { label: 'Banner dismissed', detail: 'portal_visit · banner · customer, approved proposal · banner dismissed before', trigger: 'portal_visit', placement: 'banner', ctx: { roles: ['customer'], view: 'overview', approvedAwaitingAcceptance: 1 }, answers: {}, exposure: { 'banner-proposal-approved': { selectedAt: [], impressions: 1, dismissed: true } } },
}

export function RuleConsole({ rows }: { rows: Row[] }) {
  const router = useRouter()
  const [preset, setPreset] = useState('retention-customer')
  const [drafts, setDrafts] = useState(true)
  const [result, setResult] = useState<any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // Custom synthetic context (M11 item 5): an administrator simulates a rule for a new objective without a code change.
  const [custom, setCustom] = useState({ trigger: 'portal_visit', placement: 'banner', ctx: '{\n  "roles": ["customer"],\n  "view": "overview",\n  "objectiveKeys": []\n}' })
  const [customError, setCustomError] = useState<string | null>(null)
  async function run() {
    let p = PRESETS[preset]
    if (preset === 'custom') {
      let ctx: unknown
      try { ctx = JSON.parse(custom.ctx) } catch { ctx = null }
      if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) { setCustomError('Context must be a JSON object, e.g. {"roles":["customer"]}'); return }
      setCustomError(null)
      p = { label: 'Custom', detail: '', trigger: custom.trigger, placement: custom.placement || undefined, ctx: ctx as Record<string, unknown>, answers: {} }
    }
    setBusy('sim'); const r = await postJSON('/portal-api/rules/simulate', { trigger: p.trigger, ctx: p.ctx, answers: p.answers, includeDrafts: drafts, ...(p.placement ? { placement: p.placement } : {}), ...(p.exposure ? { exposure: p.exposure } : {}) }); setBusy(null)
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
              <td data-label="Priority"><PriorityEdit value={d.priority} onSave={(n) => act(d.ruleId, { action: 'save_draft', priority: n }, 'Saved as draft: simulate, then publish')} testId={`priority-${d.ruleId}`} /></td>
              <td className="num" data-label="Published">{p ? `v${p.version}` : '—'}</td>
              <td data-label="Status"><span className={`status ${d.status === 'disabled' ? 'st-risk' : hasUnpublished ? 'st-warn' : 'st-ok'}`} data-testid={`rule-status-${d.ruleId}`}>{d.status === 'disabled' ? 'Disabled' : hasUnpublished ? 'Draft changes' : 'Published'}</span></td>
              <td className="rule-actions-cell"><div className="rule-actions">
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
          <select id="preset" className="select" value={preset} onChange={(e) => setPreset(e.target.value)} data-testid="sim-preset" aria-describedby="preset-detail">{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}<option value="custom">Custom synthetic context…</option></select>
          <p id="preset-detail" className="xs dim mono" data-testid="sim-preset-detail">{preset === 'custom' ? 'Your own synthetic context: never customer data' : PRESETS[preset].detail}</p>
          {preset === 'custom' && <div className="stack-sm" data-testid="sim-custom">
            <label htmlFor="sim-trigger" className="small muted">Trigger</label>
            <select id="sim-trigger" className="select" value={custom.trigger} onChange={(e) => setCustom({ ...custom, trigger: e.target.value })} data-testid="sim-custom-trigger">{TRIGGER_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            <label htmlFor="sim-placement" className="small muted">Placement</label>
            <select id="sim-placement" className="select" value={custom.placement} onChange={(e) => setCustom({ ...custom, placement: e.target.value })} data-testid="sim-custom-placement"><option value="">Any</option>{PLACEMENT_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            <label htmlFor="sim-ctx" className="small muted">Context (JSON)</label>
            <textarea id="sim-ctx" className="input mono xs" rows={6} value={custom.ctx} onChange={(e) => setCustom({ ...custom, ctx: e.target.value })} data-testid="sim-custom-ctx" aria-invalid={!!customError} aria-describedby={customError ? 'sim-ctx-error' : undefined} />
            {customError && <p id="sim-ctx-error" className="xs" data-tone="error" role="alert" data-testid="sim-custom-error">{customError}</p>}
          </div>}
          <label className="row small"><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} data-testid="sim-drafts" /> Include unpublished drafts</label>
          <button className="btn btn-primary btn-sm" onClick={run} data-loading={busy === 'sim'} data-testid="sim-run">Run simulation</button>
        </section>
        {result && <section className="panel panel-pad stack-sm" data-testid="sim-result" data-rule={result.rule?.ruleId ?? 'default'} aria-live="polite">
          <p className="eyebrow">Selected{result.placement ? ` · ${result.placement}` : ''}</p><h3>{result.action?.label ?? rows.find((r) => r.draft.ruleId === result.rule?.ruleId)?.draft.name ?? 'Neutral default'}</h3>
          <p className="xs mono dim">{result.rule ? `${result.rule.ruleId} ${result.rule.version ? `v${result.rule.version}` : '(unpublished draft)'}` : 'neutral default'} · {result.outcome}</p>
          <p className="xs muted">{result.reason}</p>
          <ul className="sim-rules" data-testid="sim-evaluated">{result.evaluated.map((e: any) => (
            <li key={e.ruleId} data-testid={`sim-eval-${e.ruleId}`} data-eligible={e.eligible}>
              <details open={result.rule?.ruleId === e.ruleId}>
                <summary className="xs"><span className="mono">{e.ruleId}</span> · <span className={e.eligible ? 'ok' : 'muted'}>{e.eligible ? 'eligible' : e.reason}</span></summary>
                <ul className="checks">{(e.checks ?? []).map((c: any, i: number) => <li key={i} className="xs" data-pass={c.pass} data-testid={`sim-check-${e.ruleId}-${i}`}><span aria-hidden="true">{c.pass ? '✓' : '✕'}</span> {c.test}{c.actual !== undefined && <span className="dim mono"> · saw {JSON.stringify(c.actual)}</span>}<span className="sr-only">{c.pass ? ' passed' : ' failed'}</span></li>)}</ul>
              </details></li>))}</ul>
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
