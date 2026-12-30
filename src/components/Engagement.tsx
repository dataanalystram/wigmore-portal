'use client'
/**
 * Reusable in-app engagement components (M10, requirement 4): banner, card / next-best-action, readiness checklist,
 * contextual toggletip and notification. Each renders a Payload engagement template chosen by a rule, carries its rule id,
 * version and correlation id, and reports interactions (click, dismissal, completion) to /portal-api/engagements.
 * Accessibility: native buttons and links only; every dismiss button names what it dismisses; Escape closes an open
 * toggletip and returns focus to its button; focus moves to the next landmark after a dismissal; nothing animates when
 * reduced motion is requested (global rule). Deliberately small: not a product-tour or Gainsight PX clone.
 */
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { CONSENT_COOKIE, performanceGranted } from '@/lib/consent'
import { postJSON } from './client'

export type EngagementProps = {
  placement: string; kind: string; ruleId: string; ruleVersion: number; correlationId: string; templateKey: string
  title: string; body: string; cta: { label: string; href: string } | null; dismissible: boolean; anchor: string | null
  steps: { key: string; label: string; done: boolean }[]
}
const report = (e: EngagementProps, kind: 'clicked' | 'dismissed' | 'completed') => postJSON('/portal-api/engagements', { kind, correlationId: e.correlationId, ruleId: e.ruleId }).catch(() => null)
const meta = (e: EngagementProps) => ({ 'data-rule': e.ruleId, 'data-rule-version': e.ruleVersion, 'data-template': e.templateKey, 'data-kind': e.kind, 'data-correlation': e.correlationId })
/** After a dismissal, put focus somewhere sensible rather than on <body>. */
const refocus = () => { const m = document.getElementById('main'); if (m) { m.setAttribute('tabindex', '-1'); m.focus({ preventScroll: true }) } }

function Cta({ e, className = 'btn btn-primary btn-sm' }: { e: EngagementProps; className?: string }) {
  if (!e.cta) return null
  return <Link className={className} href={e.cta.href} data-testid={`engagement-${e.placement}-cta`} onClick={() => { void report(e, 'clicked') }}>{e.cta.label}</Link>
}
function Dismiss({ e, onDone, label = 'Dismiss' }: { e: EngagementProps; onDone: () => void; label?: string }) {
  if (!e.dismissible) return null
  return <button type="button" className="eng-x" aria-label={`${label}: ${e.title}`} data-testid={`engagement-${e.placement}-dismiss`} onClick={async () => { await report(e, 'dismissed'); onDone(); refocus() }}><span aria-hidden="true">×</span></button>
}

export function Engagement({ e }: { e: EngagementProps }) {
  const [gone, setGone] = useState(false)
  if (gone) return null
  const hide = () => setGone(true)
  if (e.kind === 'checklist') return <Checklist e={e} onDone={hide} />
  if (e.kind === 'tooltip') return <Toggletip e={e} />
  if (e.kind === 'notification') return (
    <div className="eng eng-note" role="status" data-testid={`engagement-${e.placement}`} {...meta(e)}>
      <p className="small"><strong>{e.title}</strong> <span className="muted">{e.body}</span></p>
      <div className="eng-actions"><Cta e={e} className="btn btn-secondary btn-sm" /><Dismiss e={e} onDone={hide} /></div>
    </div>)
  if (e.kind === 'banner') return (
    <section className="eng eng-banner" aria-label={e.title} data-testid={`engagement-${e.placement}`} {...meta(e)}>
      <div><p className="eyebrow">For you now</p><h2 className="eng-title">{e.title}</h2><p className="small muted">{e.body}</p></div>
      <div className="eng-actions"><Cta e={e} /><Dismiss e={e} onDone={hide} /></div>
    </section>)
  // card and next_best_action
  return (
    <section className={`eng eng-card${e.kind === 'next_best_action' ? ' nba' : ''}`} aria-label={e.title} data-testid={`engagement-${e.placement}`} {...meta(e)}>
      <div className="eng-head"><p className="eyebrow">{e.kind === 'next_best_action' ? 'Suggested next step' : 'Recommended for you'}</p><Dismiss e={e} onDone={hide} /></div>
      <h3>{e.title}</h3><p className="small muted">{e.body}</p>
      {e.cta && <div className="eng-actions"><Cta e={e} className="btn btn-secondary btn-sm" /></div>}
      <p className="why">{e.ruleId} · v{e.ruleVersion}</p>
    </section>)
}

function Checklist({ e, onDone }: { e: EngagementProps; onDone: () => void }) {
  const done = e.steps.filter((s) => s.done).length
  const all = e.steps.length > 0 && done === e.steps.length
  const id = useId()
  return (
    <section className="eng eng-check" aria-labelledby={`${id}-t`} data-testid={`engagement-${e.placement}`} data-done={done} data-total={e.steps.length} {...meta(e)}>
      <div className="eng-head"><h3 id={`${id}-t`}>{e.title}</h3><Dismiss e={e} onDone={onDone} label="Hide checklist" /></div>
      <p className="small muted">{e.body}</p>
      <div className="eng-progress" role="progressbar" aria-valuemin={0} aria-valuemax={e.steps.length} aria-valuenow={done} aria-label={`${done} of ${e.steps.length} done`}><span style={{ width: `${e.steps.length ? (done / e.steps.length) * 100 : 0}%` }} /></div>
      <ol className="eng-steps">{e.steps.map((s) => (
        <li key={s.key} data-done={s.done} data-testid={`checklist-step-${s.key}`}><span className="eng-tick" aria-hidden="true" /><span>{s.label}</span><span className="sr-only">{s.done ? ' (done)' : ' (to do)'}</span></li>))}</ol>
      <div className="eng-actions">
        {all ? <button type="button" className="btn btn-primary btn-sm" data-testid={`engagement-${e.placement}-complete`} onClick={async () => { await report(e, 'completed'); onDone(); refocus() }}>All done, hide this</button> : <Cta e={e} />}
      </div>
    </section>)
}

/** Toggletip (click/Enter/Space to open, Escape or "Got it" to close): the explanation is announced via a live region. */
function Toggletip({ e }: { e: EngagementProps }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const onKey = (k: KeyboardEvent) => { if (k.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <span className="eng-tip" data-testid={`engagement-${e.placement}`} {...meta(e)}>
      <button ref={btn} type="button" className="eng-tip-btn" aria-expanded={open} aria-controls={`${id}-tip`} aria-label={`About this section: ${e.title}`} data-testid="engagement-tooltip-toggle" onClick={() => setOpen((o) => !o)}><span aria-hidden="true">?</span></button>
      <span id={`${id}-tip`} role="status" className="eng-tip-body" data-open={open} data-testid="engagement-tooltip-body">
        {open && <><strong>{e.title}</strong><span>{e.body}</span>
          <button type="button" className="btn btn-ghost btn-sm" data-testid="engagement-tooltip-done" onClick={async () => { await report(e, 'completed'); setOpen(false); btn.current?.focus() }}>Got it</button></>}
      </span>
    </span>)
}

/** In-app notice delivered on a journey (channel in_app), dismissible. */
export function Notice({ id, subject, body, ruleId }: { id: string; subject: string; body: string; ruleId: string | null }) {
  const [gone, setGone] = useState(false)
  if (gone) return null
  return (
    <div className="eng eng-note" role="status" data-testid="in-app-notice" data-rule={ruleId ?? ''}>
      <p className="small"><strong>{subject}</strong> <span className="muted">{body}</span></p>
      <div className="eng-actions"><button type="button" className="eng-x" aria-label={`Dismiss: ${subject}`} data-testid="in-app-notice-dismiss" onClick={async () => { await postJSON(`/portal-api/notices/${id}`, {}); setGone(true); refocus() }}><span aria-hidden="true">×</span></button></div>
    </div>)
}

/** Sends one /track-shaped event when, and only when, the wig_consent cookie grants performance (server re-checks). */
export function Track({ event, assetKey }: { event: 'page_view' | 'cta_clicked'; assetKey: string }) {
  useEffect(() => {
    let raw: string | null = null
    try { const c = document.cookie.split('; ').find((x) => x.startsWith(`${CONSENT_COOKIE}=`)); raw = c ? decodeURIComponent(c.slice(CONSENT_COOKIE.length + 1)) : null } catch { raw = null }
    if (!performanceGranted(raw)) return
    void postJSON('/portal-api/track', { event, assetKey, path: location.pathname })
  }, [event, assetKey])
  return null
}
