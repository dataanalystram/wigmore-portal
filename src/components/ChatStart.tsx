'use client'
/**
 * Conversation entry (M11, item 1): the person describes the outcome in their own words; the SAME deterministic
 * classifier as the ask box (/portal-api/classify, nothing stored) proposes a starting point. One clear match is
 * confirmed, a tie is picked from, no match lists every objective. Starting creates the journey through the same
 * endpoint as the form (/portal-api/journeys) and opens it in conversation mode.
 */
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { objectiveChoice, type ObjectiveChoice, type ObjectiveMatch } from '@/engine/conversation'
import { postJSON, toast } from './client'

export function ChatStart({ objectives, initialText }: { objectives: { key: string; title: string }[]; initialText: string }) {
  const router = useRouter()
  const [text, setText] = useState(initialText)
  const [said, setSaid] = useState<string | null>(null)
  const [choice, setChoice] = useState<ObjectiveChoice | null>(null)
  const [busy, setBusy] = useState(false)
  const [starting, setStarting] = useState<string | null>(null)
  const title = (k: string) => objectives.find((o) => o.key === k)?.title ?? k

  async function classify(t: string) {
    const reply = t.trim()
    if (reply.length < 3) { toast('Describe the outcome in a few words.', 'err'); return }
    setBusy(true); setSaid(reply)
    const r = await postJSON<{ matches: ObjectiveMatch[] }>('/portal-api/classify', { text: reply })
    setBusy(false)
    setChoice(objectiveChoice(r.ok ? r.data.matches : []))
  }
  const auto = useRef(false)
  useEffect(() => { if (!auto.current && initialText.trim().length >= 3) { auto.current = true; void classify(initialText) } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function start(key: string) {
    setStarting(key)
    const r = await postJSON<{ id: string }>('/portal-api/journeys', { objectiveKey: key, text: said })
    setStarting(null)
    if (!r.ok) { toast(r.data.error ?? 'Could not start.', 'err'); return }
    router.push(`/workspace/journeys/${r.data.id}/discover?mode=chat`)
  }
  const Pick = ({ k, primary }: { k: string; primary?: boolean }) => <button type="button" className={primary ? 'btn btn-primary btn-sm' : 'chip-btn'} onClick={() => start(k)} data-loading={starting === k} data-testid={`chat-objective-${k}`}>{title(k)}</button>
  return (
    <div className="chat" data-testid="chat-start">
      <div role="log" aria-live="polite" aria-label="Conversation"><ol className="chat-log">
        <li><p className="bubble portal">What outcome do you need? Describe it in your own words. Nothing is saved until you choose a starting point.</p></li>
        {said && <li><p className="bubble you" data-testid="chat-start-said">{said}</p></li>}
        {choice && <li><div className="bubble portal" data-testid="chat-start-reply" data-kind={choice.kind}>
          {choice.kind === 'confirm' && <><p>That sounds like <strong>{title(choice.match.objectiveKey)}</strong> (matched: {choice.match.matched.join(', ')}). Start there?</p><div className="row" style={{ marginTop: 8 }}><Pick k={choice.match.objectiveKey} primary /><button type="button" className="btn btn-secondary btn-sm" onClick={() => setChoice({ kind: 'choose', matches: objectives.map((o) => ({ objectiveKey: o.key, matched: [] })) })} data-testid="chat-start-other">Something else</button></div></>}
          {choice.kind === 'choose' && <><p>{choice.matches.length < objectives.length ? 'That fits more than one starting point. Which is closest?' : 'Which starting point is closest?'}</p><div className="row" style={{ marginTop: 8, gap: 6 }}>{choice.matches.map((m) => <Pick key={m.objectiveKey} k={m.objectiveKey} />)}</div></>}
          {choice.kind === 'none' && <><p>No starting point matched those words. Which is closest? “Lower cost to serve” is the general starting point.</p><div className="row" style={{ marginTop: 8, gap: 6 }}>{objectives.map((o) => <Pick key={o.key} k={o.key} />)}</div></>}
        </div></li>}
      </ol></div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void classify(text) }}>
        <label htmlFor="chat-objective" className="sr-only">Describe your objective</label>
        <div className="ask-box"><textarea id="chat-objective" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} data-testid="chat-objective-input"
          placeholder="For example: we are moving off ChurnZero before renewal" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void classify(text) } }} />
          <button type="submit" className="btn btn-primary" data-loading={busy} data-testid="chat-objective-send">Send</button></div>
      </form>
    </div>
  )
}
