/**
 * Minimal strict validator for Experience API bodies (docs/adr/0001-validation-without-zod.md).
 * Why not zod: the website has no direct zod dependency (only plugin-mcp's transitive 3.25.76), and zod < 4.6.6
 * carries GHSA-mrhx-c7xc-m3w5 (High, memory exhaustion on oversized arrays; no 3.x fix). This module rejects
 * unknown keys (mass assignment), checks array LENGTH BEFORE visiting elements and stops at the first error,
 * so an oversized array costs O(1). Payload field validation remains the admin-side validation (site approach).
 */
export class ValidationError extends Error { constructor(public path: string, message: string) { super(`${path || 'body'}: ${message}`) } }
export type V<T> = { parse: (x: unknown, path?: string) => T; optional?: true }
export type Infer<S> = S extends V<infer T> ? T : never
const fail = (p: string, m: string): never => { throw new ValidationError(p, m) }

export const v = {
  string: (o: { min?: number; max: number; pattern?: RegExp }): V<string> => ({ parse: (x, p = '') => {
    if (typeof x !== 'string') fail(p, 'expected text')
    const s = x as string
    if (s.length > o.max) fail(p, `longer than ${o.max}`)
    if (o.min !== undefined && s.length < o.min) fail(p, `shorter than ${o.min}`)
    if (o.pattern && !o.pattern.test(s)) fail(p, 'invalid format')
    return s } }),
  uuid: (): V<string> => v.string({ max: 36, pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i }),
  number: (o: { min?: number; max?: number; int?: boolean } = {}): V<number> => ({ parse: (x, p = '') => {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(p, 'expected a number')
    const n = x as number
    if (o.int && !Number.isInteger(n)) fail(p, 'expected a whole number')
    if (o.min !== undefined && n < o.min) fail(p, `below ${o.min}`)
    if (o.max !== undefined && n > o.max) fail(p, `above ${o.max}`)
    return n } }),
  boolean: (): V<boolean> => ({ parse: (x, p = '') => (typeof x === 'boolean' ? x : fail(p, 'expected true or false')) }),
  enum: <const E extends readonly string[]>(values: E): V<E[number]> => ({ parse: (x, p = '') => (typeof x === 'string' && values.includes(x) ? (x as E[number]) : fail(p, 'not an allowed value')) }),
  literalNull: (): V<null> => ({ parse: (x, p = '') => (x === null ? null : fail(p, 'expected null')) }),
  unknown: (): V<unknown> => ({ parse: (x) => x }),
  array: <T>(item: V<T>, o: { max: number; min?: number }): V<T[]> => ({ parse: (x, p = '') => {
    if (!Array.isArray(x)) fail(p, 'expected a list')
    const a = x as unknown[]
    if (a.length > o.max) fail(p, `more than ${o.max} items`) // checked BEFORE any element is visited
    if (o.min !== undefined && a.length < o.min) fail(p, `fewer than ${o.min} items`)
    return a.map((e, i) => item.parse(e, `${p}[${i}]`)) } }),
  optional: <T>(inner: V<T>): V<T | undefined> => ({ optional: true, parse: (x, p) => (x === undefined ? undefined : inner.parse(x, p)) }),
  nullable: <T>(inner: V<T>): V<T | null> => ({ parse: (x, p) => (x === null ? null : inner.parse(x, p)) }),
  union: <T extends V<unknown>[]>(opts: T): V<Infer<T[number]>> => ({ parse: (x, p = '') => {
    for (const o of opts) { try { return o.parse(x, p) as Infer<T[number]> } catch { /* try next */ } }
    return fail(p, 'does not match any allowed shape') } }),
  /** Strict object: unknown keys are rejected (mass-assignment guard). */
  object: <S extends Record<string, V<unknown>>>(shape: S): V<{ [K in keyof S]: Infer<S[K]> }> => ({ parse: (x, p = '') => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) fail(p, 'expected an object')
    const o = x as Record<string, unknown>
    const keys = Object.keys(o)
    if (keys.length > 50) fail(p, 'too many fields')
    // Security F15: own properties only. `k in shape` also matched inherited names (constructor, toString, __proto__ …), so
    // such a key passed the unexpected-field check and was then silently dropped instead of refused.
    for (const k of keys) if (!Object.hasOwn(shape, k)) fail(p ? `${p}.${k}` : k, 'unexpected field')
    const out: Record<string, unknown> = {}
    for (const [k, s] of Object.entries(shape)) {
      if (!Object.hasOwn(o, k) && !s.optional) fail(p ? `${p}.${k}` : k, 'required')
      const val = s.parse(o[k], p ? `${p}.${k}` : k)
      if (val !== undefined) out[k] = val
    }
    return out as { [K in keyof S]: Infer<S[K]> } } }),
  record: <T>(item: V<T>, o: { maxKeys: number; keyMax: number }): V<Record<string, T>> => ({ parse: (x, p = '') => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) fail(p, 'expected an object')
    const e = Object.entries(x as Record<string, unknown>)
    if (e.length > o.maxKeys) fail(p, `more than ${o.maxKeys} keys`)
    return Object.fromEntries(e.map(([k, val]) => { if (k.length > o.keyMax) fail(p, 'key too long'); return [k, item.parse(val, `${p}.${k}`)] })) } }),
  lazy: <T>(f: () => V<T>): V<T> => ({ parse: (x, p) => f().parse(x, p) }),
}
export function safeParse<T>(s: V<T>, x: unknown): { success: true; data: T } | { success: false; issue: string } {
  try { return { success: true, data: s.parse(x) } } catch (e) { if (e instanceof ValidationError) return { success: false, issue: e.message }; throw e }
}
/** Max JSON body accepted by any Experience API route, checked before parsing (resource-exhaustion guard). */
export const MAX_BODY_BYTES = 16 * 1024
