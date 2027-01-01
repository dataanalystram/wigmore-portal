'use client'
/**
 * Conversational discovery (M11, item 1): the same journey, question set, branching, validation and answer endpoint
 * as the form runner (Discovery.tsx). Only the way an answer is given differs: a typed reply read deterministically by
 * src/engine/conversation.ts, which asks to confirm or pick when a reply is ambiguous. The conversation shown is rebuilt
 * from the saved answers, so switching between form and conversation loses nothing and creates nothing.
 */
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { confirmReply, readReply, transcript, type AnswerInput, type Option, type Reading } from '@/engine/conversation'
import { progress, step, validateAnswer, visibleQuestions } from '@/engine/discovery'
import type { Answers, QuestionSet } from '@/engine/types'
import { postJSON, toast } from './client'

type Pending = Extract<Reading, { kind: 'confirm' | 'choose' | 'choose_value' }> | null
type Note = { id: number; who: 'you' | 'portal'; text: string; tone?: 'error' }

export function ChatDiscovery({ journeyId, qs, initial, startAt, locked }: { journeyId: string; qs: QuestionSet; initial: Answers; startAt: string | null; locked: boolean }) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Answers>(initial)
  const vis = useMemo(() => visibleQuestions(qs, answers), [qs, answers])
  const init = progress(qs, initial)
  const [current, setCurrent] = useState<string | null>(visibleQuestions(qs, initial).find((q) => q.qid === startAt)?.qid ?? init.firstOpen ?? (init.complete ? null : vis[0]?.qid ?? null))
  const q = vis.find((x) => x.qid === current) ?? null
  const [text, setText] = useState('')
  const [pending, setPending] = useState<Pending>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [busy, setBusy] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [turn, setTurn] = useState(0) // completed turns: lets tests and assistive tech know a reply was handled
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const pr = progress(qs, answers)
  const history = transcript(qs, answers).filter((x) => x.qid !== current)
  const idx = q ? vis.findIndex((x) => x.qid === q.qid) : vis.length
  const nid = useRef(0)
  const say = (who: Note['who'], t: string, tone?: Note['tone']) => setNotes((n) => [...n.slice(-6), { id: ++nid.current, who, text: t, tone }])

  // After the first render only (page load does not scroll or steal focus): keep the latest turn in view, focus the reply box.
  const mounted = useRef(false)
  useEffect(() => { if (mounted.current) endRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [current, notes.length, pending])
  useEffect(() => { if (!mounted.current) { mounted.current = true; return } inputRef.current?.focus() }, [current])

  const goTo = (qid: string | null) => { setCurrent(qid); setPending(null); setPicked([]); setNotes([]); setText('') }

  async function save(input: AnswerInput, _echo: string) {
    if (!q || locked) return
    const local = validateAnswer(q, input)
    if (!local.ok) { say('portal', local.error, 'error'); setTurn((n) => n + 1); return }
    setBusy(true)
    const r = await postJSON<{ next: string | null }>(`/portal-api/journeys/${journeyId}/answers`, { qid: q.qid, ...input })
    setBusy(false)
    setTurn((n) => n + 1)
    if (!r.ok) { say('portal', r.data.error ?? 'Not saved. Check your connection and try again.', 'error'); return }
    const after = { ...answers, [q.qid]: local.answer }
    setAnswers(after)
    // No "Saved: …" bubble: the answered pair just above (question + your answer, with Change) already shows it (M11 nit).
    goTo(r.data.next)
  }

  async function send(raw: string) {
    if (!q || locked || busy) return
    const reply = raw.trim()
    if (!reply) { say('portal', 'Type an answer, or choose one of the options.', 'error'); setTurn((n) => n + 1); return }
    say('you', reply); setText('')
    if (pending?.kind === 'confirm') {
      const c = confirmReply(reply)
      if (c === 'yes') { await save(pending.input, pending.echo); return }
      if (c === 'no') { setPending({ kind: 'choose', multi: false, options: q.options ?? [], preselected: [], message: 'Then which one fits?' }); setTurn((n) => n + 1); return }
    }
    const r = readReply(q, reply)
    if (r.kind === 'answer') { await save(r.input, r.echo); return }
    setTurn((n) => n + 1)
    if (r.kind === 'back') { back(); return }
    if (r.kind === 'invalid') { say('portal', r.message, 'error'); return }
    setPending(r); setPicked(r.kind === 'choose' ? r.preselected : [])
  }

  function back() {
    if (!q) { goTo(vis[vis.length - 1]?.qid ?? null); return }
    const prev = step(qs, answers, q.qid, 'prev')
    if (prev) goTo(prev.qid)
  }

  async function complete() {
    setCompleting(true)
    const r = await postJSON(`/portal-api/journeys/${journeyId}/complete`, {})
    setCompleting(false)
    if (!r.ok) { toast(r.data.error ?? 'Could not complete discovery.', 'err'); return }
    toast('Discovery complete. Your recommendation is ready.')
    router.push(`/workspace/journeys/${journeyId}?tab=recommendation`); router.refresh()
  }

  const chips: Option[] = q && (q.type === 'single' || q.type === 'multi') && !pending ? q.options ?? [] : []
  return (
    <div className="split">
      <div className="chat" data-testid="chat" data-turn={turn} data-qid={current ?? 'review'}>
        <div className="stepper" role="group" aria-label="Discovery progress" style={{ marginBottom: 24, maxWidth: 680 }}>
          <div className="stepper-meta"><span data-testid="chat-progress-label">{q ? `Question ${idx + 1} of ${vis.length}` : 'Review'}</span><span>{pr.answered}/{pr.total} answered</span></div>
          <div className="stepper-bar" role="progressbar" aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.answered} aria-label="Questions answered"><span style={{ transform: `scaleX(${pr.total ? pr.answered / pr.total : 0})` }} /></div>
        </div>
        {/* M12: the log is the one live region. An error note is announced by it like every other note; a role="alert"
            inside it made screen readers announce the error twice (assertive alert plus polite log). */}
        <div role="log" aria-live="polite" aria-label="Conversation"><ol className="chat-log" data-testid="chat-log">
          {history.map((h) => (
            <li key={h.qid} className="chat-pair" data-testid={`chat-answered-${h.qid}`}>
              <p className="bubble portal">{h.prompt}</p>
              <p className="bubble you" data-state={h.state}><span>{h.answer}</span>{!locked && <button type="button" className="chip-btn chat-change" onClick={() => goTo(h.qid)} data-testid={`chat-change-${h.qid}`} aria-label={`Change your answer to: ${h.prompt}`}>Change</button>}</p>
            </li>))}
          {q && <li className="chat-pair" data-testid="chat-current" data-qid={q.qid}>
            <p className="bubble portal" data-testid="chat-question"><strong>{q.prompt}</strong><span className="reason"><b>Why we ask:</b> {q.reason}</span>{answers[q.qid] && <span className="xs dim">Saved answer: {transcript(qs, answers).find((x) => x.qid === q.qid)?.answer}</span>}</p>
          </li>}
          {notes.map((n) => <li key={n.id}><p className={`bubble ${n.who}`} data-tone={n.tone} data-who={n.who} data-testid={`chat-note-${n.id}`}>{n.text}</p></li>)}
          {pending && <li><div className="bubble portal" data-testid="chat-clarify" data-kind={pending.kind}>
            {pending.kind === 'confirm' && <><p>{pending.message}</p><div className="row" style={{ marginTop: 8 }}><button type="button" className="btn btn-primary btn-sm" onClick={() => { say('you', 'Yes'); void save(pending.input, pending.echo) }} data-testid="chat-confirm-yes" data-loading={busy}>Yes, {pending.echo}</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => { say('you', 'No'); setPending({ kind: 'choose', multi: false, options: q?.options ?? [], preselected: [], message: 'Then which one fits?' }) }} data-testid="chat-confirm-no">No, show the options</button></div></>}
            {pending.kind === 'choose' && !pending.multi && <><p>{pending.message}</p><div className="row" style={{ marginTop: 8, gap: 6 }}>{pending.options.map((o) => <button key={o.value} type="button" className="chip-btn" onClick={() => { say('you', o.label); void save({ state: 'answered', value: o.value }, o.label) }} data-testid={`chat-pick-${o.value}`}>{o.label}</button>)}</div></>}
            {pending.kind === 'choose' && pending.multi && <fieldset className="chat-multi"><legend>{pending.message}</legend><ul className="choices">{pending.options.map((o) => <li key={o.value}><label className="choice" data-testid={`chat-pick-${o.value}`}><input type="checkbox" checked={picked.includes(o.value)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, o.value] : p.filter((x) => x !== o.value))} /><span>{o.label}</span></label></li>)}</ul>
              <button type="button" className="btn btn-primary btn-sm" disabled={!picked.length} data-loading={busy} onClick={() => { const vals = (q?.options ?? []).filter((o) => picked.includes(o.value)); say('you', vals.map((o) => o.label).join(', ')); void save({ state: 'answered', value: vals.map((o) => o.value) }, '') }} data-testid="chat-pick-apply">Use these</button></fieldset>}
            {pending.kind === 'choose_value' && <><p>{pending.message}</p><div className="row" style={{ marginTop: 8, gap: 6 }}>{pending.values.map((v, i) => <button key={v.label} type="button" className="chip-btn" onClick={() => { say('you', v.label); void save(v.input, v.label) }} data-testid={`chat-value-${i}`}>{v.label}</button>)}</div></>}
          </div></li>}
          {!q && <li><section className="bubble portal stack-sm" data-testid="chat-review"><h2 className="chat-review-h">{pr.complete ? 'That covers every required question.' : 'A few required questions are still open.'}</h2>
            <p className="small muted">{pr.complete ? 'Complete discovery to see your recommendation, or change any answer above first.' : 'Choose “Change” on an answer above, or switch to the form to see the open questions.'}</p>
            <div className="row"><button type="button" className="btn btn-primary" disabled={!pr.complete || locked} onClick={complete} data-loading={completing} data-testid="chat-complete">Complete discovery</button><a className="btn btn-ghost" href={`/workspace/journeys/${journeyId}`}>View summary</a></div></section></li>}
        </ol></div>
        <div ref={endRef} />
        {q && <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void send(text) }} data-testid="chat-form">
          {chips.length > 0 && q.type === 'single' && <div className="row chat-chips" style={{ gap: 6 }} aria-label="Quick replies" role="group">{chips.map((o) => <button key={o.value} type="button" className="chip-btn" disabled={locked || busy} onClick={() => { say('you', o.label); void save({ state: 'answered', value: o.value }, o.label) }} data-testid={`chat-quick-${o.value}`}>{o.label}</button>)}</div>}
          {q.type === 'multi' && !pending && <p className="xs dim">Options: {(q.options ?? []).map((o) => o.label).join(' · ')}. Name as many as apply.</p>}
          <label htmlFor="chat-reply" className="sr-only">Your reply</label>
          <div className="ask-box"><textarea id="chat-reply" ref={inputRef} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} disabled={locked}
            placeholder={q.type === 'number' ? 'A number, for example 14' : q.type === 'date' ? 'A date, for example 2027-06-30' : q.type === 'text' ? 'Your answer' : 'Type your answer in your own words'}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text) } }} data-testid="chat-input" />
            <button type="submit" className="btn btn-primary" disabled={locked} data-loading={busy} data-testid="chat-send">Send</button></div>
          <div className="row" style={{ marginTop: 8, gap: 6 }}>
            {q.allowUnknown && <button type="button" className="chip-btn" disabled={locked || busy} onClick={() => { say('you', 'I don’t know yet'); void save({ state: 'unknown', value: null }, 'Not known yet') }} data-testid="chat-unknown">I don’t know yet</button>}
            {q.allowNA && <button type="button" className="chip-btn" disabled={locked || busy} onClick={() => { say('you', 'Not applicable'); void save({ state: 'not_applicable', value: null }, 'Not applicable') }} data-testid="chat-na">Not applicable</button>}
            <button type="button" className="chip-btn" onClick={back} disabled={idx === 0} data-testid="chat-back">Back</button>
            <span className="xs dim">{locked ? 'Read only' : 'Saved as you go · press Enter to send'}</span>
          </div>
        </form>}
      </div>
      <aside className="stack">
        <section className="panel panel-pad"><p className="eyebrow" style={{ marginBottom: 8 }}>{qs.title} · v{qs.version}</p>
          <p className="small muted">The same questions as the form, in the same order, with the same checks. Answers are saved as you go and appear in the form too.</p></section>
      </aside>
    </div>
  )
}
