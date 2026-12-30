'use client'
import { useState } from 'react'
import { CONSENT_COOKIE, CONSENT_MAX_AGE_S, encodeConsent, PORTAL_COOKIE_POLICY } from '@/lib/consent'
import { postJSON, toast } from './client'
export function Prefs({ serviceEmail }: { serviceEmail: boolean }) {
  const [on, setOn] = useState(serviceEmail)
  const [busy, setBusy] = useState(false)
  return (
    <label className="choice" style={{ borderRadius: 10, border: '1px solid var(--line)', maxWidth: 620 }}>
      <input type="checkbox" checked={on} disabled={busy} data-testid="pref-service-email" onChange={async (e) => {
        const next = e.target.checked; setBusy(true); const r = await postJSON('/portal-api/preferences', { serviceEmail: next }); setBusy(false)
        if (!r.ok) { toast(r.data.error ?? 'Not saved', 'err'); return }
        setOn(next); toast(next ? 'Service reminders on' : 'Service reminders off')
      }} />
      <span><strong style={{ fontWeight: 500 }}>Service reminders by email</strong><span className="xs muted" style={{ display: 'block' }}>For example, a reminder that an assessment is unfinished. Never marketing. You can switch this off at any time.</span></span>
    </label>
  )
}

/**
 * Performance-cookie choice, written in the existing website's wig_consent format (src/lib/consent.ts mirrors the site),
 * so the same answer would govern both if they shared a domain. Off writes performance=0: a withdrawal, after which the
 * portal neither collects behavioural events nor uses earlier ones for decisions.
 */
export function ConsentPrefs({ granted }: { granted: boolean }) {
  const [on, setOn] = useState(granted)
  return (
    <label className="choice" style={{ borderRadius: 10, border: '1px solid var(--line)', maxWidth: 620 }}>
      <input type="checkbox" checked={on} data-testid="pref-performance-cookies" onChange={(e) => {
        const next = e.target.checked
        const value = encodeConsent({ pol: PORTAL_COOKIE_POLICY.pol, ver: PORTAL_COOKIE_POLICY.ver, at: new Date().toISOString(), choices: { functional: false, performance: next, targeting: false } })
        document.cookie = `${CONSENT_COOKIE}=${value}; Max-Age=${CONSENT_MAX_AGE_S}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
        setOn(next); toast(next ? 'Activity-based suggestions on' : 'Activity-based suggestions off; earlier activity is no longer used')
      }} />
      <span><strong style={{ fontWeight: 500 }}>Personalise with my activity (performance cookies)</strong><span className="xs muted" style={{ display: 'block' }}>Pages and objectives you open in the portal may shape suggestions on your overview. Off by default; the same cookie choice as the Wigmore website. Switching it off stops collection and stops using earlier activity.</span></span>
    </label>
  )
}
