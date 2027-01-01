/**
 * LOG HYGIENE (contact form audit fix 3, 24 Nov 2026). A failed database query makes drizzle build an error whose message
 * is "Failed query: <sql>\nparams: <every bound value>", and whose `params` property holds the same values. Payload logs
 * that error, so a refused insert used to print a visitor's name, email and message to the server log. This pino
 * `hooks.logMethod` (src/payload.config.ts) rewrites every log call: "params: …" is cut from any string, and errors are
 * logged as { type, message, stack, code, cause } only (no `params`, `query` or other own properties).
 */
// Security pass F4: also redact what Postgres and libraries put INTO messages: e-mail addresses, bearer tokens and JWT/JWE
// strings, and the quoted input of "invalid input syntax for type …: \"<value>\"" (a request parameter echoed by the DB).
export const scrubText = (s: string) => s
  .replace(/params:[\s\S]*/g, 'params: [redacted]')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
  .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
  .replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*){1,4}/g, '[token]')
  .replace(/(invalid input syntax for type [a-z ]+: )"[^"]*"/gi, '$1"[redacted]"')

const scrub = (v: unknown, depth = 0): unknown => {
  if (typeof v === 'string') return scrubText(v)
  if (depth > 4 || v === null || typeof v !== 'object') return v
  if (v instanceof Error) {
    const e = v as Error & { code?: unknown; cause?: unknown; status?: unknown }
    return { type: e.name, message: scrubText(String(e.message ?? '')), stack: e.stack ? scrubText(e.stack) : undefined, code: e.code, status: e.status, cause: e.cause === undefined ? undefined : scrub(e.cause, depth + 1) }
  }
  if (Array.isArray(v)) return v.map((x) => scrub(x, depth + 1))
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, k === 'params' ? '[redacted]' : scrub(x, depth + 1)]))
}

/** pino `hooks.logMethod`: redact the arguments, then log as usual. */
export function redactLogArgs(this: unknown, args: unknown[], method: (...a: unknown[]) => void) {
  return method.apply(this, args.map((a) => scrub(a)) as never)
}
