'use client'
/** Outcome verification controls (M11 item 2). Each step posts to /portal-api/outcomes/:id/verification; the server and
 * the database decide who may do what (self-verification is refused there too). */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'

type Act = 'submit_evidence' | 'request_verification' | 'verify' | 'return'
const DONE: Record<Act, string> = { submit_evidence: 'Evidence submitted', request_verification: 'Verification requested. An authorised reviewer is asked to check it.', verify: 'Result verified', return: 'Result returned with your reason' }

export function OutcomeVerification({ outcomeId, version, status, contributor, canReview, selfAuthored }: { outcomeId: string; version: number; status: string; contributor: boolean; canReview: boolean; selfAuthored: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState<Act | null>(null)
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  async function act(action: Act, body: Record<string, string | number> = {}) {
    setBusy(action)
    const r = await postJSON(`/portal-api/outcomes/${outcomeId}/verification`, { action, ...body })
    setBusy(null)
    if (!r.ok) { toast(r.data.error ?? 'Not recorded', 'err'); return }
    toast(DONE[action]); setReference(''); setReason(''); router.refresh()
  }
  const id = (k: string) => `${k}-${outcomeId}`
  return (
    <div className="stack-sm outcome-verify" data-testid={`outcome-verify-${outcomeId}`}>
      {contributor && (status === 'result_recorded' || status === 'evidence_submitted') && (
        <form className="row" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); if (reference.trim().length < 3) { toast('Name the evidence (for example the report it comes from).', 'err'); return } void act('submit_evidence', { reference }) }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}><label htmlFor={id('ref')}>Evidence for this result</label><input id={id('ref')} className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. Renewal report export, Q1 (demo)" data-testid={`outcome-reference-${outcomeId}`} /></div>
          <button className="btn btn-secondary" data-loading={busy === 'submit_evidence'} data-testid={`outcome-submit-evidence-${outcomeId}`}>Submit evidence</button>
        </form>)}
      {contributor && status === 'evidence_submitted' && <div><button type="button" className="btn btn-primary btn-sm" onClick={() => act('request_verification')} data-loading={busy === 'request_verification'} data-testid={`outcome-request-verification-${outcomeId}`}>Request verification</button></div>}
      {status === 'verification_pending' && canReview && !selfAuthored && (
        <div className="stack-sm" data-testid={`outcome-review-${outcomeId}`} data-version={version}>
          <label htmlFor={id('reason')} className="small muted">Reason (required to return the result)</label>
          <textarea id={id('reason')} className="textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} data-testid={`outcome-reason-${outcomeId}`} />
          <div className="row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => act('verify', { version })} data-loading={busy === 'verify'} data-testid={`outcome-verify-btn-${outcomeId}`}>Verify this result</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { if (reason.trim().length < 5) { toast('Say why the result is returned (a short reason).', 'err'); return } void act('return', { reason, version }) }} data-loading={busy === 'return'} data-testid={`outcome-return-btn-${outcomeId}`}>Return with reason</button>
          </div>
        </div>)}
      {status === 'verification_pending' && canReview && selfAuthored && <p className="xs dim" data-testid={`outcome-self-${outcomeId}`}>You recorded or evidenced this result, so another authorised reviewer verifies it.</p>}
      {status === 'verification_pending' && !canReview && <p className="xs dim">Waiting for an authorised reviewer.</p>}
    </div>
  )
}
