import type { Answers, Condition, Ctx } from './types'

const cmp = (op: string, a: unknown, b: unknown): boolean => {
  switch (op) {
    case 'eq': return a === b
    case 'neq': return a !== b
    case 'in': return Array.isArray(b) && b.includes(a as never)
    case 'includes': return Array.isArray(a) && a.includes(b as never)
    case 'gt': return typeof a === 'number' && typeof b === 'number' && a > b
    case 'gte': return typeof a === 'number' && typeof b === 'number' && a >= b
    case 'lt': return typeof a === 'number' && typeof b === 'number' && a < b
    case 'lte': return typeof a === 'number' && typeof b === 'number' && a <= b
    case 'exists': return a !== undefined && a !== null
    default: return false
  }
}

/** Evaluate a condition. Unknown operators or malformed nodes evaluate to false (fail closed). */
export function evaluate(c: Condition | null | undefined, answers: Answers, ctx: Ctx = {}): boolean {
  if (!c) return true
  if ('all' in c) return Array.isArray(c.all) && c.all.every((x) => evaluate(x, answers, ctx))
  if ('any' in c) return Array.isArray(c.any) && c.any.some((x) => evaluate(x, answers, ctx))
  if ('not' in c) return !evaluate(c.not, answers, ctx)
  if ('q' in c) {
    const a = answers[c.q]
    if (c.op === 'answered') return a?.state === 'answered'
    if (c.op === 'unknown') return a?.state === 'unknown'
    if (!a || a.state !== 'answered') return false
    return cmp(c.op, a.value, c.value)
  }
  if ('ctx' in c) return cmp(c.op, ctx[c.ctx], c.value)
  return false
}

/** Number of leaf conditions: used as the specificity tie-breaker in ranking. */
export const specificity = (c: Condition | null | undefined): number => {
  if (!c) return 0
  if ('all' in c) return c.all.reduce((n, x) => n + specificity(x), 0)
  if ('any' in c) return c.any.length ? Math.min(...c.any.map(specificity)) : 0
  if ('not' in c) return specificity(c.not)
  return 1
}

/** One explained gate or leaf condition: what was tested, whether it passed, and the value it saw. */
export type Check = { test: string; pass: boolean; actual?: unknown }
const show = (x: unknown) => (x === undefined ? 'missing' : JSON.stringify(x))
/**
 * Condition-by-condition explanation (M10 rule preview): one Check per leaf, in order, with the value it saw, prefixed
 * by its group ("all of", "any of", "not"). Uses evaluate() for each leaf, so the explanation can never disagree with the decision.
 */
export function explain(c: Condition | null | undefined, answers: Answers, ctx: Ctx = {}, prefix = ''): Check[] {
  if (!c) return [{ test: `${prefix}no conditions (always matches)`, pass: true }]
  if ('all' in c) return (Array.isArray(c.all) ? c.all : []).flatMap((x) => explain(x, answers, ctx, `${prefix}all of › `))
  if ('any' in c) return (Array.isArray(c.any) ? c.any : []).flatMap((x) => explain(x, answers, ctx, `${prefix}any of › `))
  if ('not' in c) return explain(c.not, answers, ctx, `${prefix}not › `).map((k) => ({ ...k, pass: !k.pass }))
  if ('q' in c) {
    const a = answers[c.q]
    return [{ test: `${prefix}answer ${c.q} ${c.op}${c.value === undefined ? '' : ` ${show(c.value)}`}`, pass: evaluate(c, answers, ctx), actual: a ? (a.state === 'answered' ? a.value : a.state) : 'not answered' }]
  }
  if ('ctx' in c) return [{ test: `${prefix}context ${c.ctx} ${c.op}${c.value === undefined ? '' : ` ${show(c.value)}`}`, pass: evaluate(c, answers, ctx), actual: ctx[c.ctx] === undefined ? 'missing' : ctx[c.ctx] }]
  return [{ test: `${prefix}malformed condition (fails closed)`, pass: false }]
}
