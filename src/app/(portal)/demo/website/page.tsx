import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { DemoWebsiteControls } from '@/components/DemoWebsite'
import { Shell } from '@/components/Shell'
import { CONSENT_COOKIE, decodeConsent, performanceGranted, PORTAL_COOKIE_POLICY } from '@/lib/consent'
import { DEMO_AID_COOKIE, DEMO_TOPICS, demoEnabled, FALLBACK_VARIANT, pickVariant, recent } from '@/lib/demoWebsite'
import { content } from '@/portal/config'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Local integration demo: website personalisation', robots: { index: false, follow: false } }

/**
 * M11 item 6. A stand-in for a public website page, served by the portal locally, to show how the site's consent and
 * /track contract can drive approved content variants. It deliberately does not read the portal session: whoever is
 * signed in, this page knows only the anonymous `wig_aid` (and only with consent). See src/lib/demoWebsite.ts.
 */
export default async function DemoWebsite() {
  if (!demoEnabled()) notFound()
  const jar = await cookies()
  const raw = jar.get(CONSENT_COOKIE)?.value
  const consented = performanceGranted(raw)
  const answered = !!decodeConsent(raw)
  const { variant, reason } = pickVariant(consented, consented ? recent(jar.get(DEMO_AID_COOKIE)?.value) : [])
  const [v, fallback] = await Promise.all([content([variant]), content([FALLBACK_VARIANT])])
  const shown = v[0] ?? fallback[0] ?? null
  const state = consented ? 'granted' : answered ? 'denied' : 'absent'
  return (
    <Shell actor={null}>
      <div className="container page" data-testid="demo-website" data-consent={state}>
        <p className="panel panel-pad small" role="note" data-testid="demo-label"><strong>Local integration demo — not the public website</strong></p>
        <header className="page-head">
          <p className="eyebrow">Website personalisation · consent-aware</p>
          <h1>Customer success, from the outcome back</h1>
          <p className="lead">This page stands in for a website page. With performance-cookie consent it remembers, anonymously, which topics you looked at and shows an approved content variant. Without consent everyone sees the same generic content and nothing is collected.</p>
        </header>
        <div className="split">
          <div className="stack-lg">
            <section className="panel panel-pad stack-sm" data-testid="demo-variant" data-variant={shown ? (v[0] ? variant : FALLBACK_VARIANT) : 'none'} aria-labelledby="demo-variant-title">
              <p className="eyebrow">{consented && variant !== FALLBACK_VARIANT ? 'Suggested for you (anonymous, with your consent)' : 'For everyone'}</p>
              <h2 id="demo-variant-title" data-testid="demo-variant-title">{shown?.title ?? 'Start from the outcome you need'}</h2>
              <p className="small muted" data-testid="demo-variant-body">{shown?.body ?? 'Choose an objective to see where it can lead.'}</p>
              <p className="xs dim mono" data-testid="demo-reason">{reason}</p>
            </section>
            <section className="stack-sm">
              <h2>Topics</h2>
              <DemoWebsiteControls topics={DEMO_TOPICS.map((t) => ({ assetKey: t.assetKey, label: t.label }))} consented={consented} policy={{ pol: PORTAL_COOKIE_POLICY.pol, ver: PORTAL_COOKIE_POLICY.ver }} />
            </section>
          </div>
          <aside className="panel panel-pad stack-sm" data-testid="demo-privacy">
            <p className="eyebrow">What this demo does with your visit</p>
            <p className="small muted">Consent: <strong data-testid="demo-consent-state">{state === 'granted' ? 'performance cookies allowed' : state === 'denied' ? 'performance cookies refused' : 'not answered yet'}</strong>.</p>
            <p className="small muted">It uses the same consent cookie and event format as the website. Topics are remembered only against a random anonymous id, in memory, for 30 minutes, and never against your portal account or name.</p>
          </aside>
        </div>
      </div>
    </Shell>
  )
}
