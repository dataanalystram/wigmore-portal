'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'
/** Author edits create a NEW version (old versions, and any approved version, are never changed). */
export function ProposalEditor({ proposalId, assumptions }: { proposalId: string; assumptions: string[] }) {
  const router = useRouter()
  const [text, setText] = useState(assumptions.join('\n'))
  const [busy, setBusy] = useState(false)
  return (
    <form className="stack-sm" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true)
      const lines = text.split('\n').map((s) => s.trim()).filter(Boolean)
      const r = await postJSON(`/portal-api/proposals/${proposalId}`, { action: 'revise', assumptions: lines })
      setBusy(false)
      if (!r.ok) { toast(r.data.error ?? 'Not saved', 'err'); return }
      toast('Saved as a new draft version'); router.refresh()
    }}>
      <label htmlFor="assumptions" className="small muted">Assumptions (one per line)</label>
      <textarea id="assumptions" className="textarea" rows={4} value={text} onChange={(e) => setText(e.target.value)} data-testid="assumptions-input" />
      <div><button className="btn btn-secondary btn-sm" data-loading={busy} data-testid="save-revision">Save as new version</button></div>
    </form>
  )
}
export function ReviewForm({ proposalId, fingerprint }: { proposalId: string; fingerprint: string }) {
  const router = useRouter()
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  async function act(action: 'approve' | 'request_changes' | 'reject') {
    if (action !== 'approve' && comment.trim().length < 5) { toast(action === 'reject' ? 'Say why this version is declined (a short comment).' : 'Say what should change (a short comment).', 'err'); return }
    setBusy(action)
    const r = await postJSON(`/portal-api/proposals/${proposalId}`, { action, fingerprint, comment: comment || undefined })
    setBusy(null)
    if (!r.ok) { toast(r.data.error ?? 'Not recorded', 'err'); return }
    toast(action === 'approve' ? 'Version approved' : action === 'reject' ? 'Proposal declined' : 'Changes requested'); router.refresh()
  }
  return (
    <div className="stack-sm" data-testid="review-form">
      <label htmlFor="review-comment" className="small muted">Comment for the author (required to return or decline)</label>
      <textarea id="review-comment" className="textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} data-testid="review-comment" />
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => act('approve')} data-loading={busy === 'approve'} data-testid="approve-proposal">Approve this version</button>
        <button type="button" className="btn btn-secondary" onClick={() => act('request_changes')} data-loading={busy === 'request_changes'} data-testid="request-changes">Request changes</button>
        <button type="button" className="btn btn-danger" onClick={() => act('reject')} data-loading={busy === 'reject'} data-testid="reject-proposal">Decline</button>
      </div>
      <p className="xs dim mono">Fingerprint {fingerprint.slice(0, 16)}… · approval is recorded against this exact content</p>
    </div>
  )
}
export function OutcomeForm({ outcomeId }: { outcomeId: string }) {
  const router = useRouter()
  const [actual, setActual] = useState('')
  const [evidence, setEvidence] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="row" style={{ alignItems: 'end', marginTop: 12 }} onSubmit={async (e) => {
      e.preventDefault(); const n = Number(actual)
      if (!Number.isFinite(n) || actual === '' || evidence.trim().length < 3) { toast('Enter the measured value and where it comes from.', 'err'); return }
      setBusy(true); const r = await postJSON(`/portal-api/outcomes/${outcomeId}`, { actual: n, evidence }); setBusy(false)
      if (!r.ok) { toast(r.data.error ?? 'Not saved', 'err'); return }
      toast('Evidence recorded'); router.refresh()
    }}>
      <div className="field" style={{ width: 140 }}><label htmlFor={`a-${outcomeId}`}>Measured value</label><input id={`a-${outcomeId}`} className="input num" inputMode="decimal" value={actual} onChange={(e) => setActual(e.target.value)} data-testid={`outcome-actual-${outcomeId}`} /></div>
      <div className="field" style={{ flex: 1, minWidth: 200 }}><label htmlFor={`e-${outcomeId}`}>Evidence source</label><input id={`e-${outcomeId}`} className="input" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="e.g. Q1 renewal report" data-testid={`outcome-evidence-${outcomeId}`} /></div>
      <button className="btn btn-secondary" data-loading={busy} data-testid={`record-outcome-${outcomeId}`}>Record</button>
    </form>
  )
}
