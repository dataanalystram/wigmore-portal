/**
 * M11 item 6: local website-personalisation demo (/demo/website). NOT the public website.
 * Mirrors the website's contract: the `wig_consent` cookie (src/lib/consent.ts, same format and rules) and its
 * `POST /track {event, assetKey, path}` endpoint, including the anonymous first-party id cookie `wig_aid` that exists
 * only while performance consent is current.
 *
 * Anonymous by construction: the demo never reads the portal session, never writes to the portal database and keys what
 * it remembers only by the random `wig_aid`, in this process's memory (bounded, 30-minute lifetime, gone on restart).
 * So nothing here can link anonymous behaviour to a named person. Content shown is only APPROVED (published) Payload
 * content variants; without consent everyone gets the same generic fallback.
 */
export const DEMO_AID_COOKIE = 'wig_aid'
export const DEMO_EVENTS = ['page_view', 'cta_clicked', 'document_card_clicked', 'click'] as const
/** Only outside a production environment (local integration demo). */
export const demoEnabled = () => process.env.PORTAL_ENV !== 'production'

/** Topics a visitor can look at on the demo page: asset key (site tracking key) → approved content variant. */
export const DEMO_TOPICS = [
  { assetKey: 'objective_migrate-platform', label: 'Migrating a customer success platform', variant: 'case-migration' },
  { assetKey: 'objective_improve-onboarding', label: 'Shortening customer onboarding', variant: 'case-onboarding' },
  { assetKey: 'objective_improve-education', label: 'Starting a customer academy', variant: 'new-academy-guide' },
] as const
export const FALLBACK_VARIANT = 'default-catalogue'

type Seen = { assetKey: string; at: number }
const TTL_MS = 30 * 60 * 1000, MAX_IDS = 1000, MAX_EVENTS = 20
const g = globalThis as unknown as { __demoInterest?: Map<string, Seen[]> }
const store = (): Map<string, Seen[]> => (g.__demoInterest ??= new Map<string, Seen[]>())

export function remember(aid: string, assetKey: string, now = Date.now()) {
  const m = store()
  if (!m.has(aid) && m.size >= MAX_IDS) m.delete(m.keys().next().value as string)
  const list = (m.get(aid) ?? []).filter((s) => now - s.at < TTL_MS)
  list.push({ assetKey, at: now })
  m.set(aid, list.slice(-MAX_EVENTS))
}
export function forget(aid: string | undefined) { if (aid) store().delete(aid) }
export function recent(aid: string | undefined, now = Date.now()): string[] {
  if (!aid) return []
  return (store().get(aid) ?? []).filter((s) => now - s.at < TTL_MS).map((s) => s.assetKey).reverse()
}
/** Which approved variant to show: the most recent known topic with consent; otherwise the generic fallback. */
export function pickVariant(consented: boolean, seen: string[]): { variant: string; reason: string } {
  if (!consented) return { variant: FALLBACK_VARIANT, reason: 'no performance consent: generic content, behaviour not used' }
  for (const k of seen) { const t = DEMO_TOPICS.find((x) => x.assetKey === k); if (t) return { variant: t.variant, reason: `consented interest: ${t.assetKey}` } }
  return { variant: FALLBACK_VARIANT, reason: 'consent given, no interest recorded yet: generic content' }
}
