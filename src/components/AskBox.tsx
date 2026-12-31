'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postJSON, toast } from './client'

type Match = { objectiveKey: string; title?: string; matched: string[] }
/** Free-text objective → deterministic classification (nothing stored until the user starts a journey). */
export function AskBox({ signedIn, canStart }: { signedIn: boolean; canStart: boolean }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  async function explore() {
    if (text.trim().length < 3) { toast('Describe the outcome in a few words.', 'err'); return }
    setBusy(true)
    const r = await postJSON<{ matches: Match[] }>('/portal-api/classify', { text })
    setBusy(false)
    setMatches(r.ok ? r.data.matches : [])
  }
  async function start(key: string, chat = false) {
    setStarting(chat ? `chat:${key}` : key)
    const r = await postJSON<{ id: string }>('/portal-api/journeys', { objectiveKey: key, text })
    setStarting(null)
    if (!r.ok) { toast(r.data.error ?? 'Could not start.', 'err'); return }
    router.push(`/workspace/journeys/${r.data.id}/discover${chat ? '?mode=chat' : ''}`)
  }
  return (
    <div className="ask">
      <form className="ask-box" onSubmit={(e) => { e.preventDefault(); explore() }}>
        <label htmlFor="objective-text" className="sr-only">Describe your objective</label>
        <textarea id="objective-text" data-testid="objective-input" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="For example: reduce onboarding from 30 to 20 days for new accounts"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); explore() } }} />
        <button type="submit" className="btn btn-primary" data-testid="objective-explore" data-loading={busy}>Find a pathway</button>
      </form>
      <p className="ask-hint">No contact details needed. Press <span className="kbd">Enter</span> to continue.{signedIn && canStart && <> Prefer a conversation? <Link href={`/workspace/chat${text.trim().length >= 3 ? `?text=${encodeURIComponent(text.trim())}` : ''}`} data-testid="ask-chat">Talk it through instead</Link>.</>}</p>
      {matches && (
        <div className="match" data-testid="objective-matches" aria-live="polite">
          {matches.length === 0 ? <p className="small">No starting point matched those words. Choose one below, or start with general outcome discovery.</p> : (
            <div className="stack-sm">
              <p className="eyebrow">Closest starting points</p>
              {matches.map((m, i) => (
                <div key={m.objectiveKey} className="row-between">
                  <div><strong>{m.title}</strong> <span className="xs dim mono">matched: {m.matched.join(', ')}</span></div>
                  {signedIn && canStart
                    ? <span className="row" style={{ gap: 6 }}><button type="button" className={`btn ${i === 0 ? 'btn-primary' : 'btn-secondary'} btn-sm`} data-testid={`start-${m.objectiveKey}`} data-loading={starting === m.objectiveKey} onClick={() => start(m.objectiveKey)}>Start discovery</button>
                      <button type="button" className="btn btn-ghost btn-sm" data-testid={`start-chat-${m.objectiveKey}`} data-loading={starting === `chat:${m.objectiveKey}`} onClick={() => start(m.objectiveKey, true)}>As a conversation</button></span>
                    : <Link className="btn btn-secondary btn-sm" href={`/explore/${m.objectiveKey}`} data-testid={`explore-${m.objectiveKey}`}>See what we ask</Link>}
                </div>))}
            </div>)}
        </div>)}
    </div>
  )
}
export function StartButton({ objectiveKey, label = 'Start discovery', primary = true }: { objectiveKey: string; label?: string; primary?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`} data-testid={`start-${objectiveKey}`} data-loading={busy} onClick={async () => {
    setBusy(true); const r = await postJSON<{ id: string }>('/portal-api/journeys', { objectiveKey }); setBusy(false)
    if (!r.ok) { toast(r.data.error ?? 'Could not start.', 'err'); return }
    router.push(`/workspace/journeys/${r.data.id}/discover`)
  }}>{label}</button>
}
