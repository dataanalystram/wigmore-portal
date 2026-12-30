/**
 * Multichannel delivery policy (M10, requirement 5; prompt §15, board 15). One customer event, one decision, several
 * channel adapters. Pure: the caller resolves who may receive what (RLS-scoped recipients, preferences) and how much was
 * already sent; this decides per channel and recipient whether to deliver, preview (email adapter) or suppress, and why.
 *
 * Order of checks for every delivery: authorisation → suppression → consent/preferences → frequency cap → dedupe key.
 * Dedupe is enforced by the database (portal.engagements.dedupe_key UNIQUE); the key is built here so tests can see it.
 */
export type DeliveryChannel = 'portal' | 'in_app' | 'internal' | 'email'
export type Purpose = 'transactional' | 'service' | 'marketing'
export type Recipient = { id: string; name: string; role: 'self' | 'consultant' | 'gainsight_ae' }
export type ChannelTemplate = { channel: DeliveryChannel; templateKey: string; purpose: Purpose; audience: 'self' | 'consultant' | 'gainsight_ae' }
export type PolicyInput = {
  event: string
  journeyId: string
  ruleId: string
  ruleVersion: number
  periodKey: string                         // e.g. the UTC day: one delivery per channel, recipient and day
  authorised: boolean                       // the actor may see the journey (RLS already returned it)
  self: Recipient
  consultants: Recipient[]                  // delegated consultants of the journey's organisation (active delegation)
  aes: Recipient[]                          // Gainsight AEs assigned to the organisation (no such model yet: G15)
  prefs: { serviceEmail: boolean; marketingEmail?: boolean }
  suppressedBecause?: string | null         // e.g. "journey closed": nothing but the record is written
  sentInWindow: Record<string, number>      // `${channel}:${recipientId}` → deliveries in the cap window
  cap: { max: number; windowHours: number }
  templates: ChannelTemplate[]
}
export type Delivery = { channel: DeliveryChannel; templateKey: string; purpose: Purpose; recipient: Recipient | null; status: 'delivered' | 'previewed' | 'suppressed'; reason: string; dedupeKey: string }

export function planDelivery(p: PolicyInput): Delivery[] {
  if (!p.authorised) return [] // never decide, never record, for a journey the actor cannot see
  const out: Delivery[] = []
  const key = (t: ChannelTemplate, r: Recipient | null) => `${p.event}:${p.journeyId}:${p.ruleId}:${t.templateKey}:${t.channel}:${r?.id ?? 'none'}:${p.periodKey}`
  const suppress = (t: ChannelTemplate, r: Recipient | null, reason: string, code: string) =>
    out.push({ channel: t.channel, templateKey: t.templateKey, purpose: t.purpose, recipient: r, status: 'suppressed', reason, dedupeKey: `${key(t, r)}:s:${code}` })
  for (const t of p.templates) {
    const recipients = t.audience === 'self' ? [p.self] : t.audience === 'consultant' ? p.consultants : p.aes
    if (!recipients.length) {
      suppress(t, null, t.audience === 'consultant' ? 'no authorised recipient: the organisation has no active consultant delegation' : 'no authorised recipient: Gainsight AE routing is not configured (Requires Mark, G15)', 'no-recipient')
      continue
    }
    for (const r of recipients) {
      if (p.suppressedBecause) { suppress(t, r, `suppressed: ${p.suppressedBecause}`, 'suppressed'); continue }
      if (t.channel === 'email') {
        if (t.purpose === 'marketing' && !p.prefs.marketingEmail) { suppress(t, r, 'no consent: marketing email needs explicit consent', 'no-consent'); continue }
        if (t.purpose === 'service' && !p.prefs.serviceEmail) { suppress(t, r, 'no consent: service email preference is off', 'no-consent'); continue }
      }
      const sent = p.sentInWindow[`${t.channel}:${r.id}`] ?? 0
      if (sent >= p.cap.max) { suppress(t, r, `frequency cap ${p.cap.max}/${p.cap.windowHours}h reached`, 'cap'); continue }
      out.push({ channel: t.channel, templateKey: t.templateKey, purpose: t.purpose, recipient: r, status: t.channel === 'email' ? 'previewed' : 'delivered',
        reason: t.channel === 'email' ? 'email adapter: preview only, nothing sent (ADR-009)' : 'eligible', dedupeKey: key(t, r) })
    }
  }
  return out
}
