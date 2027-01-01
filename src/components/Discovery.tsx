'use client'
/**
 * Adaptive discovery runner: one question at a time, branching computed by the same pure engine as the server
 * (the server re-validates every answer). Saves on every step (autosave), supports back, unknown / not applicable,
 * jumping to any answered question to revise it, and resuming where the journey left off.
 */
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isAnswered, progress, step, validateAnswer, visibleQuestions } from '@/engine/discovery'
import type { Answer, Answers, Question, QuestionSet } from '@/engine/types'
import { postJSON, toast } from './client'

type Content = { title: string; body: string; ruleId?: string; ruleVersion?: number; outcome?: string } | null
type Save = 'idle' | 'saving' | 'saved' | 'error'

export function Discovery({ journeyId, qs, initial, startAt, locked }: { journeyId: string; qs: QuestionSet; initial: Answers; startAt: string | null; locked: boolean }) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Answers>(initial)
  const vis = useMemo(() => visibleQuestions(qs, answers), [qs, answers])
  const firstOpen = progress(qs, initial).firstOpen
  const [current, setCurrent] = useState<string | null>(vis.find((q) => q.qid === startAt)?.qid ?? firstOpen ?? (progress(qs, initial).complete ? null : vis[0]?.qid ?? null))
  const q = vis.find((x) => x.qid === current) ?? null
  const [draft, setDraft] = useState<unknown>(q ? answers[q.qid]?.value ?? (q.type === 'multi' ? [] : '') : '')
  const [error, setError] = useState<string | null>(null)
  const [save, setSave] = useState<Save>('idle')
  const [content, setContent] = useState<Content>(null)
  const [completing, setCompleting] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const pr = progress(qs, answers)
  const idx = q ? vis.findIndex((x) => x.qid === q.qid) : vis.length

  const goTo = (qid: string | null, ans = answers) => {
    setCurrent(qid); setError(null)
    const nq = visibleQuestions(qs, ans).find((x) => x.qid === qid)
    setDraft(nq ? ans[nq.qid]?.value ?? (nq.type === 'multi' ? [] : '') : '')
  }
  // Move focus to the new question (or the review heading) after React has committed it, so keyboard and
  // screen-reader users land on what changed. Skipped on first render so page load does not steal focus.
  const headRef = useRef<HTMLElement | null>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    headRef.current?.focus()
  }, [current])
  const shake = () => { bodyRef.current?.classList.remove('shake'); void bodyRef.current?.offsetWidth; bodyRef.current?.classList.add('shake') }

  async function submit(state: Answer['state']) {
    if (!q || locked) return
    const input = { state, value: state === 'answered' ? (q.type === 'number' && draft !== '' ? Number(draft) : draft) : null }
    const local = validateAnswer(q, input)
    if (!local.ok) { setError(local.error); shake(); return }
    const optimistic = { ...answers, [q.qid]: local.answer }
    setSave('saving'); setError(null)
    const r = await postJSON<{ next: string | null; content: Content }>(`/portal-api/journeys/${journeyId}/answers`, { qid: q.qid, ...input })
    if (!r.ok) { setSave('error'); setError(r.data.error ?? 'Not saved. Check your connection and try again.'); shake(); return }
    setAnswers(optimistic); setSave('saved'); setContent(r.data.content)
    goTo(r.data.next, optimistic)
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

  return (
    <div className="split">
      <div>
        <div className="stepper" role="group" aria-label="Discovery progress" style={{ marginBottom: 40, maxWidth: 680 }}>
          <div className="stepper-meta"><span data-testid="progress-label">{q ? `Question ${idx + 1} of ${vis.length}` : 'Review'}</span><span>{pr.answered}/{pr.total} answered</span></div>
          <div className="stepper-bar" role="progressbar" aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.answered} aria-label="Questions answered"><span style={{ transform: `scaleX(${pr.total ? pr.answered / pr.total : 0})` }} /></div>
        </div>
        {q ? (
          <form key={q.qid} className="step-in" onSubmit={(e) => { e.preventDefault(); submit('answered') }} noValidate data-testid="question-form" data-qid={q.qid}>
            <fieldset className="question" aria-describedby={`reason-${q.qid}${error ? ` err-${q.qid}` : ''}`}>
              <legend data-testid="question-prompt"><span id="q-legend" ref={(el) => { headRef.current = el }} tabIndex={-1}>{q.prompt}</span></legend>
              <p className="reason" id={`reason-${q.qid}`}><b>Why we ask:</b> {q.reason}</p>
              <div className="question-body" ref={bodyRef}>
                <Input q={q} value={draft} onChange={(v) => { setDraft(v); setError(null) }} invalid={!!error} />
                {error && <p className="field-error" id={`err-${q.qid}`} role="alert" data-testid="question-error">{error}</p>}
                {(q.allowUnknown || q.allowNA) && <div className="alt-answers">
                  {q.allowUnknown && <button type="button" className="chip-btn" data-testid="answer-unknown" aria-pressed={answers[q.qid]?.state === 'unknown'} onClick={() => submit('unknown')} disabled={locked}>I don’t know yet</button>}
                  {q.allowNA && <button type="button" className="chip-btn" data-testid="answer-na" aria-pressed={answers[q.qid]?.state === 'not_applicable'} onClick={() => submit('not_applicable')} disabled={locked}>Not applicable</button>}
                </div>}
              </div>
            </fieldset>
            <div className="q-actions">
              <button type="button" className="btn btn-secondary" onClick={back} disabled={idx === 0} data-testid="question-back">Back</button>
              <button type="submit" className="btn btn-primary" data-loading={save === 'saving'} disabled={locked} data-testid="question-next">{step(qs, { ...answers, [q.qid]: { state: 'answered', value: draft as never } }, q.qid, 'next') ? 'Save and continue' : 'Save'}</button>
              <span className="save-state" data-state={save} data-testid="save-state" aria-live="polite">{save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' : save === 'error' ? 'Not saved' : locked ? 'Read only' : 'Saved as you go'}</span>
            </div>
          </form>
        ) : (
          <section className="step-in stack" data-testid="discovery-review">
            <h2 id="q-legend" ref={(el) => { headRef.current = el }} tabIndex={-1}>{pr.complete ? 'All required questions answered' : 'A few required questions are still open'}</h2>
            <p className="muted" style={{ maxWidth: 620 }}>{pr.complete ? 'Review the summary, correct anything, then complete discovery to see your recommendation. Unknown answers stay visible as open items.' : 'Answer the open questions marked in the list, or choose “I don’t know yet” where that is honest.'}</p>
            <div className="row">
              <button type="button" className="btn btn-primary" disabled={!pr.complete || locked} onClick={complete} data-loading={completing} data-testid="complete-discovery">Complete discovery</button>
              <button type="button" className="btn btn-secondary" onClick={back} data-testid="question-back">Back</button>
              <a className="btn btn-ghost" href={`/workspace/journeys/${journeyId}`}>View summary</a>
            </div>
          </section>
        )}
      </div>
      <aside className="stack">
        <nav className="panel panel-pad" aria-label="Questions in this assessment">
          <p className="eyebrow" style={{ marginBottom: 8 }}>{qs.title} · v{qs.version}</p>
          <ol className="qlist" data-testid="question-list">
            {vis.map((x) => {
              const st = x.qid === current ? 'current' : answers[x.qid]?.state === 'unknown' ? 'unknown' : isAnswered(answers[x.qid]) ? 'answered' : 'open'
              return <li key={x.qid} data-state={st}>{isAnswered(answers[x.qid]) || x.qid === current ? <button type="button" onClick={() => goTo(x.qid)} data-testid={`jump-${x.qid}`}>{x.prompt}</button> : <span>{x.prompt}</span>}</li>
            })}
          </ol>
        </nav>
        {content && <section className="panel panel-pad" data-testid="rule-content" data-rule={content.ruleId} aria-live="polite"><p className="eyebrow">{content.outcome === 'fallback' ? 'Before you continue' : 'Relevant to your answer'}</p><h3 style={{ marginBottom: 8 }}>{content.title}</h3><p className="small muted">{content.body}</p><p className="why xs dim mono" style={{ marginTop: 10 }}>{content.ruleId} · v{content.ruleVersion}</p></section>}
      </aside>
    </div>
  )
}

function Input({ q, value, onChange, invalid }: { q: Question; value: unknown; onChange: (v: unknown) => void; invalid: boolean }) {
  const id = `in-${q.qid}`
  if (q.type === 'single' || q.type === 'multi') {
    const multi = q.type === 'multi'
    const arr = Array.isArray(value) ? (value as string[]) : []
    return (
      <ul className="choices" aria-invalid={invalid} data-testid="choices">
        {(q.options ?? []).map((o) => (
          <li key={o.value}><label className="choice" data-testid={`choice-${o.value}`}>
            <input type={multi ? 'checkbox' : 'radio'} name={q.qid} value={o.value} checked={multi ? arr.includes(o.value) : value === o.value}
              onChange={(e) => onChange(multi ? (e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value)) : o.value)} />
            <span>{o.label}</span></label></li>))}
      </ul>)
  }
  if (q.type === 'text') return <div className="field" style={{ maxWidth: 560 }}><label htmlFor={id}>Your answer</label><textarea id={id} className="textarea" maxLength={q.validation?.maxLength ?? 1000} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} data-testid="answer-text" /></div>
  if (q.type === 'number') return <div className="field" style={{ maxWidth: 220 }}><label htmlFor={id}>Number{q.validation?.max !== undefined ? ` (${q.validation.min ?? 0}–${q.validation.max})` : ''}</label><input id={id} className="input num" inputMode="decimal" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} data-testid="answer-number" /></div>
  return <div className="field" style={{ maxWidth: 220 }}><label htmlFor={id}>Date</label><input id={id} type="date" className="input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} data-testid="answer-date" /></div>
}
