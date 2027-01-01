import { evaluate } from './conditions'
import type { Answer, Answers, Question, QuestionSet, SummaryGroup } from './types'

/** Questions visible for the current answers, in configured order. Hidden questions' answers are ignored. */
export const visibleQuestions = (set: QuestionSet, answers: Answers): Question[] => {
  const out: Question[] = []
  const effective: Answers = {}
  for (const q of set.questions) {
    if (evaluate(q.visibleWhen ?? null, effective)) {
      out.push(q)
      if (answers[q.qid]) effective[q.qid] = answers[q.qid]
    }
  }
  return out
}

export type ValidationResult = { ok: true; answer: Answer } | { ok: false; error: string }

/** Validate one submitted answer against its question. Returns a normalised answer. */
export function validateAnswer(q: Question, input: { state: Answer['state']; value?: unknown }): ValidationResult {
  if (input.state === 'unknown') return q.allowUnknown ? { ok: true, answer: { state: 'unknown', value: null } } : { ok: false, error: 'An answer is needed for this question.' }
  if (input.state === 'not_applicable') return q.allowNA ? { ok: true, answer: { state: 'not_applicable', value: null } } : { ok: false, error: 'This question applies to your situation.' }
  const v = input.value
  const opts = new Set((q.options ?? []).map((o) => o.value))
  const val = q.validation ?? {}
  switch (q.type) {
    case 'single':
      if (typeof v !== 'string' || !opts.has(v)) return { ok: false, error: 'Choose one of the options.' }
      return { ok: true, answer: { state: 'answered', value: v } }
    case 'multi': {
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !opts.has(x))) return { ok: false, error: 'Choose from the listed options.' }
      const uniq = [...new Set(v as string[])]
      if (uniq.length < (val.minSelect ?? 1)) return { ok: false, error: `Choose at least ${val.minSelect ?? 1}.` }
      if (val.maxSelect && uniq.length > val.maxSelect) return { ok: false, error: `Choose at most ${val.maxSelect}.` }
      return { ok: true, answer: { state: 'answered', value: uniq } }
    }
    case 'text': {
      if (typeof v !== 'string' || !v.trim()) return { ok: false, error: 'Enter a short answer.' }
      const max = val.maxLength ?? 1000
      if (v.length > max) return { ok: false, error: `Keep it under ${max} characters.` }
      return { ok: true, answer: { state: 'answered', value: v.trim() } }
    }
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
      if (!Number.isFinite(n)) return { ok: false, error: 'Enter a number.' }
      if (val.min !== undefined && n < val.min) return { ok: false, error: `Enter ${val.min} or more.` }
      if (val.max !== undefined && n > val.max) return { ok: false, error: `Enter ${val.max} or less.` }
      return { ok: true, answer: { state: 'answered', value: n } }
    }
    case 'date': {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return { ok: false, error: 'Enter a date (YYYY-MM-DD).' }
      if (val.notBefore === 'today' && v < new Date().toISOString().slice(0, 10)) return { ok: false, error: 'Choose a date from today onwards.' }
      return { ok: true, answer: { state: 'answered', value: v } }
    }
  }
}

/** Navigation: the next/previous visible question relative to `current` (null = start). */
export function step(set: QuestionSet, answers: Answers, current: string | null, dir: 'next' | 'prev'): Question | null {
  const vis = visibleQuestions(set, answers)
  if (current === null) return vis[0] ?? null
  const i = vis.findIndex((q) => q.qid === current)
  if (i === -1) return vis[0] ?? null
  return dir === 'next' ? vis[i + 1] ?? null : vis[i - 1] ?? null
}

export const isAnswered = (a?: Answer) => !!a && (a.state === 'answered' || a.state === 'unknown' || a.state === 'not_applicable')

export type Progress = { answered: number; total: number; requiredMissing: string[]; complete: boolean; firstOpen: string | null }
export function progress(set: QuestionSet, answers: Answers): Progress {
  const vis = visibleQuestions(set, answers)
  const answered = vis.filter((q) => isAnswered(answers[q.qid])).length
  const requiredMissing = vis.filter((q) => q.required && !isAnswered(answers[q.qid])).map((q) => q.qid)
  return { answered, total: vis.length, requiredMissing, complete: requiredMissing.length === 0, firstOpen: vis.find((q) => !isAnswered(answers[q.qid]))?.qid ?? null }
}

/** How an answer reads back to people (summary, conversation transcript). */
export const displayAnswer = (q: Question, a: Answer): string => {
  if (a.state === 'unknown') return 'Not known yet'
  if (a.state === 'not_applicable') return 'Not applicable'
  const label = (v: string) => q.options?.find((o) => o.value === v)?.label ?? v
  if (Array.isArray(a.value)) return a.value.map(label).join(', ')
  return typeof a.value === 'string' ? label(a.value) : String(a.value)
}

export type SummaryItem = { qid: string; question: string; answer: string; state: Answer['state'] }
export type DiscoverySummary = {
  groups: Record<SummaryGroup, SummaryItem[]>
  missing: { qid: string; question: string; required: boolean }[]
  assumptions: string[]
  readinessGaps: string[]
}

/** The discovery summary (prompt §12): confirmed facts by group, missing info, assumptions, readiness gaps. */
export function summarize(set: QuestionSet, answers: Answers): DiscoverySummary {
  const groups = { objective: [], requirements: [], systems: [], constraints: [], success: [], timeline: [], context: [] } as DiscoverySummary['groups']
  const missing: DiscoverySummary['missing'] = []
  const assumptions: string[] = []
  const readinessGaps: string[] = []
  for (const q of visibleQuestions(set, answers)) {
    const a = answers[q.qid]
    if (!a) { missing.push({ qid: q.qid, question: q.prompt, required: q.required }); continue }
    groups[q.summaryGroup].push({ qid: q.qid, question: q.prompt, answer: displayAnswer(q, a), state: a.state })
    if (a.state === 'unknown') {
      missing.push({ qid: q.qid, question: q.prompt, required: q.required })
      if (q.assumptionIfUnknown) assumptions.push(q.assumptionIfUnknown)
    }
    if (a.state === 'answered' && q.qid.endsWith('_readiness') && (a.value === 'not_started' || a.value === 'partial')) readinessGaps.push(`${q.prompt} ${displayAnswer(q, a)}`)
  }
  return { groups, missing, assumptions, readinessGaps }
}
