/** Shared engine types. The engine is pure (no I/O): config in, decisions out (ADR-007). */
export type AnswerState = 'answered' | 'unknown' | 'not_applicable'
export type AnswerValue = string | number | string[] | null
export type Answer = { state: AnswerState; value: AnswerValue }
export type Answers = Record<string, Answer>

/** Condition language shared by question visibility, pathway eligibility and personalisation rules. */
export type Op = 'eq' | 'neq' | 'in' | 'includes' | 'answered' | 'unknown' | 'gt' | 'gte' | 'lt' | 'lte' | 'exists'
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { q: string; op: Op; value?: unknown }
  | { ctx: string; op: Op; value?: unknown }

export type QuestionType = 'single' | 'multi' | 'text' | 'number' | 'date'
export type SummaryGroup = 'objective' | 'requirements' | 'systems' | 'constraints' | 'success' | 'timeline' | 'context'
export type Question = {
  qid: string
  prompt: string
  reason: string                    // shown to the user: why we ask (board 10 UX rule)
  type: QuestionType
  options?: { value: string; label: string }[]
  required: boolean
  allowUnknown?: boolean
  allowNA?: boolean
  visibleWhen?: Condition | null
  validation?: { min?: number; max?: number; maxLength?: number; minSelect?: number; maxSelect?: number; notBefore?: 'today' }
  sensitivity: 'public' | 'internal' | 'confidential'
  retention: string
  ontologyField?: string
  decision: string                  // the downstream decision this answer feeds (board 08)
  summaryGroup: SummaryGroup
  assumptionIfUnknown?: string
}
export type QuestionSet = { key: string; version: number; title: string; questions: Question[] }

export type Ctx = Record<string, unknown>
