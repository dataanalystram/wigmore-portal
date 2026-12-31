'use client'
/** The assignee's controls on a manual assigned action (help request, discovery review). The server re-checks everything. */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'

type Move = 'respond' | 'request_correction' | 'complete'
const DONE: Record<Move, string> = { respond: 'Response sent to the customer', request_correction: 'Correction requested from the customer', complete: 'Action completed' }
export function ActionControls({ id, kind }: { id: string; kind: string }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<Move | null>(null)
  async function go(move: Move) {
    if (move !== 'complete' && note.trim().length < 5) { toast('Add a short note for the customer.', 'err'); return }
    setBusy(move)
    const r = await postJSON(`/portal-api/actions/${id}`, { move, note: note.trim() || undefined })
    setBusy(null)
    if (!r.ok) { toast(r.data.error ?? 'Not recorded', 'err'); return }
    toast(DONE[move]); setNote(''); router.refresh()
  }
  return (
    <div className="stack-sm action-controls" data-testid={`action-controls-${id}`}>
      <label htmlFor={`note-${id}`} className="xs muted">Note for the customer (needed to respond or ask for a correction)</label>
      <textarea id={`note-${id}`} className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`action-note-${id}`} />
      <div className="row" style={{ gap: 6 }}>
        {kind === 'help_request' && <button type="button" className="btn btn-primary btn-sm" onClick={() => go('respond')} data-loading={busy === 'respond'} data-testid={`action-respond-${id}`}>Respond</button>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => go('request_correction')} data-loading={busy === 'request_correction'} data-testid={`action-correction-${id}`}>Request correction</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => go('complete')} data-loading={busy === 'complete'} data-testid={`action-complete-${id}`}>Complete</button>
      </div>
    </div>
  )
}
