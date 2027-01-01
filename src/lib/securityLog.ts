import crypto from 'node:crypto'
import { scrubText } from './logRedact'
/**
 * Security event log lines (security pass, docs/SECURITY.md §2 R, docs/ASVS-L2.md V16). One JSON object per line, so a
 * value can never start a new line or forge a field (log injection); every string is scrubbed (e-mail addresses, tokens,
 * JWTs) and capped. Subjects are written only as a salted hash. No bodies, cookies, addresses or names.
 */
export type SecurityEvent = 'portal.refused' | 'portal.auth'
export const subjectHash = (sub: string | null | undefined) =>
  sub ? crypto.createHash('sha256').update(`${process.env.PAYLOAD_SECRET ?? ''}|subject|${sub}`).digest('hex').slice(0, 16) : null
export function securityLine(evt: SecurityEvent, fields: Record<string, string | number | boolean | null | undefined>): string {
  const out: Record<string, string | number | boolean | null> = { evt }
  for (const [k, v] of Object.entries(fields)) out[k] = typeof v === 'string' ? scrubText(v).slice(0, 160) : (v ?? null)
  out.at = new Date().toISOString()
  return JSON.stringify(out)
}
export const securityEvent = (evt: SecurityEvent, fields: Parameters<typeof securityLine>[1]) => console.warn(securityLine(evt, fields))
/** Reason class for a failed sign-in: our own error messages, or a jose error code; never the raw token or claim values. */
export const authFailureReason = (e: unknown) => {
  const code = (e as { code?: string })?.code
  if (typeof code === 'string' && /^ERR_[A-Z_]+$/.test(code)) return code
  const m = String((e as Error)?.message ?? '')
  const known = ['state mismatch', 'sign-in refused', 'nonce mismatch', 'id token azp mismatch', 'not an access token', 'token mismatch', 'no portal role']
  return known.find((k) => m === k) ?? (/^token endpoint \d{3}$/.test(m) ? m : 'error')
}
