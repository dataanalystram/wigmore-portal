'use client'
/** M11 item 6: consent buttons and topic links for the local website demo. Sends nothing without performance consent. */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { CONSENT_COOKIE, CONSENT_MAX_AGE_S, encodeConsent } from '../lib/consent'

type Topic = { assetKey: string; label: string }
export function DemoWebsiteControls({ topics, consented, policy }: { topics: Topic[]; consented: boolean; policy: { pol: string; ver: string } }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  function answer(performance: boolean) {
    const value = encodeConsent({ pol: policy.pol, ver: policy.ver, at: new Date().toISOString(), choices: { functional: false, performance, targeting: false } })
    document.cookie = `${CONSENT_COOKIE}=${value}; path=/; max-age=${CONSENT_MAX_AGE_S}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`
    // Withdrawing also tells /track, which deletes the anonymous id and what it held (as the site does).
    if (!performance) void fetch('/demo/website/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).finally(() => router.refresh())
    else router.refresh()
  }
  async function view(t: Topic) {
    if (!consented) return // the site's banner script sends nothing until consent; /track is the server-side backstop
    setBusy(t.assetKey)
    await fetch('/demo/website/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'cta_clicked', assetKey: t.assetKey, path: '/demo/website' }) }).catch(() => null)
    setBusy(null); router.refresh()
  }
  return (
    <div className="stack-sm">
      <ul className="list panel" data-testid="demo-topics">{topics.map((t) => (
        <li key={t.assetKey}><button type="button" className="btn btn-secondary btn-sm" data-track-key={t.assetKey} data-testid={`demo-topic-${t.assetKey}`} data-loading={busy === t.assetKey} onClick={() => void view(t)}>Read about {t.label.toLowerCase()}</button></li>))}</ul>
      <div className="row" role="group" aria-label="Performance cookies">
        <button type="button" className="btn btn-primary btn-sm" data-testid="demo-consent-accept" onClick={() => answer(true)}>Allow performance cookies</button>
        <button type="button" className="btn btn-ghost btn-sm" data-testid="demo-consent-reject" onClick={() => answer(false)}>Refuse performance cookies</button>
      </div>
    </div>
  )
}
