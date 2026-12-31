/**
 * Conversational discovery (M11, item 1). A chat view over the SAME question sets, branching (visibleQuestions),
 * validation (validateAnswer), persistence (/portal-api/journeys/:id/answers) and recommendation engine as the form.
 * This module only turns a typed reply into an answer the form could have produced. It is pure and deterministic:
 * no network, no LLM, no learned model. When a reply is ambiguous it never guesses; it asks the person to confirm
 * one reading or pick between readings.
 *
 * Matching rules (documented in docs/DECISION-REGISTER.md, DR-M11-1):
 * - commands first: "I don't know" → unknown (when the question allows it), "not applicable" → n/a (when allowed), "back".
 * - single choice: an exact label/value or the option number answers; otherwise options are scored by how many of their
 *   significant words appear in the reply. One option with words matched, no other option matched and at least half
 *   of its words present answers; one option matched less fully asks to confirm; a tie (or no match) asks to pick.
 * - multiple choice: whole labels found in the reply are taken first, then the rest is split on commas, "and", "&", "/"
 *   and each part matched like a single choice. Every part resolved answers; otherwise the person picks, with the
 *   resolved options preselected.
 * - number: exactly one number answers ("about 14%" → 14, "1,200" → 1200); several numbers ask which one; none is an error.
 * - date: ISO YYYY-MM-DD answers; D/M/YYYY answers when only one reading is a valid date (or both readings agree),
 *   otherwise the person picks between day-first and month-first.
 * - free text: the trimmed reply.
 * Every answer still passes validateAnswer here and again on the server.
 */
import { displayAnswer, validateAnswer, visibleQuestions } from './discovery'
import type { Answer, AnswerState, Answers, Question, QuestionSet } from './types'

export type AnswerInput = { state: AnswerState; value: string | number | string[] | null }
export type Option = { value: string; label: string }
export type Reading =
  | { kind: 'answer'; input: AnswerInput; echo: string }
  | { kind: 'confirm'; input: AnswerInput; echo: string; message: string }
  | { kind: 'choose'; multi: boolean; options: Option[]; preselected: string[]; message: string }
  | { kind: 'choose_value'; values: { input: AnswerInput; label: string }[]; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'back' }

const STOP = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'for', 'and', 'or', 'it', 'is', 'we', 'our', 'my', 'i', 'im', 'us', 'use', 'using', 'have', 'has', 'with', 'on', 'at', 'by', 'from', 'its', 'there', 'per', 'about', 'some', 'mostly', 'just', 'this', 'that', 'be', 'are', 'do', 'does', 'what', 'which', 'one', 'yet'])
export const norm = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%]+/g, ' ').trim()} `.replace(/\s+/g, ' ')
const words = (s: string) => norm(s).trim().split(' ').filter((w) => w && !STOP.has(w))
const optionWords = (o: Option) => [...new Set([...words(o.label), ...words(o.value.replace(/_/g, ' '))])]
/** A reply word matches an option word when equal, or (both at least 4 letters) one starts with the other ("migrate" ~ "migration"). */
const wordMatch = (reply: string[], w: string) => reply.some((r) => r === w || (r.length >= 4 && w.length >= 4 && (r.startsWith(w) || w.startsWith(r))))

const UNKNOWN = [' i dont know ', ' i do not know ', ' dont know ', ' do not know ', ' not sure ', ' unknown ', ' no idea ', ' idk ', ' i dont know yet ', ' unsure ', ' not known ']
const NOT_APPLICABLE = [' not applicable ', ' n a ', ' na ', ' does not apply ', ' doesnt apply ']
const BACK = [' back ', ' go back ', ' previous ', ' previous question ']
const YES = [' yes ', ' y ', ' yes please ', ' correct ', ' right ', ' yep ', ' confirm ', ' thats right ', ' ok ']
const NO = [' no ', ' n ', ' nope ', ' not that ', ' wrong ', ' no thanks ']
const is = (t: string, list: string[]) => list.includes(t)

/** A yes or no reply to "Did you mean …?" (null when it is neither: treat it as a new answer). */
export function confirmReply(text: string): 'yes' | 'no' | null {
  const t = norm(text)
  return is(t, YES) ? 'yes' : is(t, NO) ? 'no' : null
}

type Match = { option: Option; score: number; coverage: number; exact: boolean }
function scoreOptions(text: string, options: Option[]): Match[] {
  const t = norm(text)
  const reply = words(text)
  return options.map((o) => {
    const exact = t === norm(o.label) || t === norm(o.value.replace(/_/g, ' '))
    const ow = optionWords(o)
    const hit = ow.filter((w) => wordMatch(reply, w)).length
    return { option: o, score: exact ? 1000 : hit, coverage: ow.length ? hit / ow.length : 0, exact }
  })
}

type SingleResult = { kind: 'answer'; option: Option } | { kind: 'confirm'; option: Option } | { kind: 'choose'; options: Option[] }
/** Deterministic single-option match (see the module comment). */
export function matchSingle(text: string, options: Option[]): SingleResult {
  const ord = norm(text).match(/^ (?:option |number )?(\d{1,2}) $/)
  if (ord) { const i = Number(ord[1]) - 1; if (i >= 0 && i < options.length) return { kind: 'answer', option: options[i] } }
  const m = scoreOptions(text, options)
  const exact = m.find((x) => x.exact)
  if (exact) return { kind: 'answer', option: exact.option }
  const max = Math.max(0, ...m.map((x) => x.score))
  if (max === 0) return { kind: 'choose', options }
  const tops = m.filter((x) => x.score === max)
  if (tops.length > 1) return { kind: 'choose', options: tops.map((x) => x.option) }
  const top = tops[0]
  const others = m.filter((x) => x !== top && x.score > 0).length
  return others === 0 && top.coverage >= 0.5 ? { kind: 'answer', option: top.option } : { kind: 'confirm', option: top.option }
}

/** Numbers in a reply: "1,200" is one thousand two hundred; "3.5" and "3,5" are decimals. */
export function numbersIn(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/-?\d+(?:,\d{3})+(?:\.\d+)?|-?\d+(?:[.,]\d+)?/g)) {
    const raw = m[0]
    const n = /,\d{3}(?:\D|$)/.test(raw) && !/,\d{1,2}$/.test(raw) ? Number(raw.replace(/,/g, '')) : Number(raw.replace(',', '.'))
    if (Number.isFinite(n) && !out.includes(n)) out.push(n)
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')
const validYmd = (y: number, m: number, d: number) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d }
/** Candidate ISO dates for a reply (one = clear, two = ambiguous day/month order, none = not a date). */
export function datesIn(text: string): string[] {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (iso) return validYmd(+iso[1], +iso[2], +iso[3]) ? [`${iso[1]}-${iso[2]}-${iso[3]}`] : []
  const dmy = text.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/)
  if (!dmy) return []
  const [a, b, y] = [+dmy[1], +dmy[2], +dmy[3]]
  const dayFirst = validYmd(y, b, a) ? `${y}-${pad(b)}-${pad(a)}` : null
  const monthFirst = validYmd(y, a, b) ? `${y}-${pad(a)}-${pad(b)}` : null
  return [...new Set([dayFirst, monthFirst].filter((x): x is string => !!x))]
}

const answerOrInvalid = (q: Question, input: AnswerInput, echo: string): Reading => {
  const v = validateAnswer(q, input)
  return v.ok ? { kind: 'answer', input: { state: v.answer.state, value: v.answer.value }, echo } : { kind: 'invalid', message: v.error }
}
const labelOf = (q: Question, v: string) => q.options?.find((o) => o.value === v)?.label ?? v

/** Read one typed reply to question q. Pure: same question and text, same reading. */
export function readReply(q: Question, text: string): Reading {
  const t = norm(text)
  if (t.trim() === '') return { kind: 'invalid', message: 'Type an answer, or choose one of the options.' }
  if (is(t, BACK)) return { kind: 'back' }
  if (is(t, UNKNOWN)) return q.allowUnknown ? { kind: 'answer', input: { state: 'unknown', value: null }, echo: 'Not known yet' } : { kind: 'invalid', message: 'An answer is needed for this question.' }
  if (is(t, NOT_APPLICABLE)) return q.allowNA ? { kind: 'answer', input: { state: 'not_applicable', value: null }, echo: 'Not applicable' } : { kind: 'invalid', message: 'This question applies to your situation.' }
  const options = q.options ?? []
  switch (q.type) {
    case 'single': {
      const r = matchSingle(text, options)
      if (r.kind === 'answer') return answerOrInvalid(q, { state: 'answered', value: r.option.value }, r.option.label)
      if (r.kind === 'confirm') return { kind: 'confirm', input: { state: 'answered', value: r.option.value }, echo: r.option.label, message: `Did you mean “${r.option.label}”?` }
      return { kind: 'choose', multi: false, options: r.options, preselected: [], message: r.options.length === options.length ? 'I could not match that to one of the options. Which one fits?' : 'That fits more than one option. Which one do you mean?' }
    }
    case 'multi': {
      // Separators kept (and spaced) so whole labels can be found first, including labels that contain "and".
      let rest = ` ${text.toLowerCase().replace(/[’']/g, '').replace(/([,;&+/])/g, ' $1 ').replace(/[^a-z0-9%,;&+/]+/g, ' ').trim()} `.replace(/\s+/g, ' ')
      const picked: string[] = []
      for (const o of [...options].sort((x, y) => y.label.length - x.label.length)) {
        const l = norm(o.label)
        if (rest.includes(l)) { picked.push(o.value); rest = rest.replace(l, ' , ') }
      }
      const parts = rest.split(/[,;&+/]| and | as well as /).map((s) => s.trim()).filter((s) => words(s).length > 0)
      let unresolved = false
      for (const p of parts) {
        const r = matchSingle(p, options)
        if (r.kind === 'answer') { if (!picked.includes(r.option.value)) picked.push(r.option.value) }
        else { unresolved = true; if (r.kind === 'confirm' && !picked.includes(r.option.value)) picked.push(r.option.value) }
      }
      picked.sort((x, y) => options.findIndex((o) => o.value === x) - options.findIndex((o) => o.value === y)) // option order, like the form
      if (!unresolved && picked.length) return answerOrInvalid(q, { state: 'answered', value: picked }, picked.map((v) => labelOf(q, v)).join(', '))
      return { kind: 'choose', multi: true, options, preselected: picked, message: picked.length ? 'I am not sure I caught all of that. Check the options I picked and change any that are wrong.' : 'I could not match that to the options. Choose all that apply.' }
    }
    case 'number': {
      const ns = numbersIn(text)
      if (ns.length === 0) return { kind: 'invalid', message: 'Enter a number.' }
      if (ns.length > 1) return { kind: 'choose_value', values: ns.slice(0, 4).map((n) => ({ input: { state: 'answered', value: n }, label: String(n) })), message: 'I found more than one number. Which one should I record?' }
      return answerOrInvalid(q, { state: 'answered', value: ns[0] }, String(ns[0]))
    }
    case 'date': {
      const ds = datesIn(text)
      if (ds.length === 0) return { kind: 'invalid', message: 'Enter a date (YYYY-MM-DD).' }
      if (ds.length > 1) return { kind: 'choose_value', values: ds.map((d, i) => ({ input: { state: 'answered', value: d }, label: `${d} (${i === 0 ? 'day first' : 'month first'})` })), message: 'That date can be read two ways. Which one do you mean?' }
      return answerOrInvalid(q, { state: 'answered', value: ds[0] }, ds[0])
    }
    case 'text':
      return answerOrInvalid(q, { state: 'answered', value: text.trim() }, text.trim())
  }
}

export type TranscriptItem = { qid: string; prompt: string; answer: string; state: Answer['state'] }
/** The conversation so far, rebuilt from the saved answers of the visible questions (so a mode switch loses nothing). */
export function transcript(set: QuestionSet, answers: Answers): TranscriptItem[] {
  return visibleQuestions(set, answers).filter((q) => answers[q.qid]).map((q) => ({ qid: q.qid, prompt: q.prompt, answer: displayAnswer(q, answers[q.qid]), state: answers[q.qid].state }))
}

export type ObjectiveMatch = { objectiveKey: string; title?: string; score?: number; matched: string[] }
export type ObjectiveChoice = { kind: 'none' } | { kind: 'confirm'; match: ObjectiveMatch } | { kind: 'choose'; matches: ObjectiveMatch[] }
/** Starting point from /portal-api/classify: one clear leader is confirmed, a tie is picked from, nothing lists every objective. */
export function objectiveChoice(matches: ObjectiveMatch[]): ObjectiveChoice {
  if (!matches.length) return { kind: 'none' }
  const s = (m: ObjectiveMatch) => m.score ?? m.matched.length
  const top = s(matches[0])
  const tied = matches.filter((m) => s(m) === top)
  return tied.length === 1 ? { kind: 'confirm', match: matches[0] } : { kind: 'choose', matches: tied }
}
