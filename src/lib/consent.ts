/**
 * Consent check that mirrors the existing Wigmore website (private repo): src/lib/consentCookie.ts there.
 * Same cookie (`wig_consent`), same format (v=1&pol=…&ver=…&at=…&<category>=1|0), same categories
 * (strictly-necessary is never stored; functional, performance, targeting need consent), same rules:
 *  - an answer older than 6 months (plus one day of clock skew) is not consent;
 *  - an answer for another policy reference or version is not consent;
 *  - behavioural events need `performance`, exactly as the site's /track does (performanceGranted()).
 * Isomorphic (no Node or React imports): the Account page writes the cookie in the browser, the server reads it.
 * docs/WEBSITE-PERSONALISATION.md explains the mapping and what a shared deployment would need (Requires Mark).
 */
export const CONSENT_COOKIE = 'wig_consent'
export const CONSENT_MAX_AGE_S = 60 * 60 * 24 * 182
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000
export const COOKIE_CATEGORIES = ['strictly-necessary', 'functional', 'performance', 'targeting'] as const
export type CurrentCookiePolicy = { pol: string; ver: string; consentCategories: string[] }
/**
 * The cookie policy the portal checks against. The site reads its current published policy from Payload; the portal
 * has no policy of its own yet, so this mirrors the site's reference and version (Proposal; one shared policy and
 * domain is a decision for Mark as DPO, docs/DECISION-REGISTER.md).
 */
export const PORTAL_COOKIE_POLICY: CurrentCookiePolicy = { pol: process.env.PORTAL_COOKIE_POLICY_REF ?? 'POL-COOKIE', ver: process.env.PORTAL_COOKIE_POLICY_VER ?? '0.2', consentCategories: ['functional', 'performance', 'targeting'] }

export type ConsentState = { pol: string; ver: string; at: string; choices: Record<string, boolean> }
const RESERVED = ['v', 'pol', 'ver', 'at', 'rid']

export function decodeConsent(raw: string | undefined | null): ConsentState | null {
  if (!raw) return null
  try {
    const p = new URLSearchParams(raw.includes('%') && !raw.includes('&') ? decodeURIComponent(raw) : raw)
    if (p.get('v') !== '1' || !p.get('pol') || !p.get('ver') || !p.get('at') || Number.isNaN(Date.parse(p.get('at')!))) return null
    const choices: Record<string, boolean> = {}
    for (const [k, v] of p.entries()) if (!RESERVED.includes(k)) choices[k] = v === '1'
    return { pol: p.get('pol')!, ver: p.get('ver')!, at: p.get('at')!, choices }
  } catch { return null }
}

export function encodeConsent(s: { pol: string; ver: string; at: string; choices: Record<string, boolean> }): string {
  const p = new URLSearchParams({ v: '1', pol: s.pol, ver: s.ver, at: s.at })
  for (const [k, yes] of Object.entries(s.choices)) if (k !== 'strictly-necessary' && !RESERVED.includes(k)) p.set(k, yes ? '1' : '0')
  return p.toString()
}

export function consentIsCurrent(s: ConsentState | null, now = Date.now(), currentVersion?: string): s is ConsentState {
  if (!s) return false
  const age = now - Date.parse(s.at)
  if (age < -CLOCK_SKEW_MS || age > CONSENT_MAX_AGE_S * 1000) return false
  if (currentVersion && s.ver !== currentVersion) return false
  return true
}

/** Same decision as the site's performanceGranted(): fail closed without a current policy or a matching answer. */
export function performanceGranted(raw: string | undefined | null, current: CurrentCookiePolicy | null = PORTAL_COOKIE_POLICY, now = Date.now()): boolean {
  if (!current) return false
  const s = decodeConsent(raw)
  if (!consentIsCurrent(s, now, current.ver)) return false
  if (s.pol !== current.pol) return false
  if (!current.consentCategories.includes('performance')) return false
  return s.choices.performance === true
}

/** The site's /track event schema: same token rule, same bounds (path only, never the query string). */
export const TRACK_TOKEN = /^[a-z0-9][a-z0-9:_./-]{0,79}$/i
export const TRACK_MAX_BODY = 2048
