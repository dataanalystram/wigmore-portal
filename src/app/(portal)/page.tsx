import Link from 'next/link'
import { getActor } from '@/auth/actor'
import { AskBox } from '@/components/AskBox'
import { Shell } from '@/components/Shell'
import { content, objectives } from '@/portal/config'
import { canAuthorProposal } from '@/portal/types'

export const dynamic = 'force-dynamic'
const PRODUCTS = [
  { key: 'skilljar', name: 'Skilljar', line: 'Customer education and academies.' },
  { key: 'gainsight-cs', name: 'Gainsight CS', line: 'Health scores, success plans and journeys for CSMs.' },
  { key: 'staircase', name: 'Staircase', line: 'Customer intelligence from emails, calls and tickets.' },
]

export default async function Landing() {
  const [actor, objs, cases] = await Promise.all([getActor().catch(() => null), objectives(), content(['case-onboarding', 'case-migration'])])
  return (
    <Shell actor={actor} current="/">
      <section className="hero">
        <div className="hero-grid" aria-hidden="true" />
        <div className="container">
          <p className="eyebrow">Wigmore · customer success and education services</p>
          <h1>What would you like to achieve today?</h1>
          <p className="lead muted" style={{ marginTop: 20, maxWidth: 640, fontSize: '1.125rem' }}>Describe the outcome in your own words or pick a starting point. We ask only what a recommendation needs, and your answers are saved as you go.</p>
          <AskBox signedIn={!!actor} canStart={!!actor && canAuthorProposal(actor)} />
          {actor && <p className="small muted" style={{ marginTop: 16 }} data-testid="signed-in-note">Signed in as {actor.name}. <Link href="/workspace" className="arrow-link" style={{ borderBottom: '1px solid var(--line-2)' }}>Go to your workspace</Link></p>}
        </div>
      </section>
      <section className="container" id="objectives" aria-labelledby="obj-h" style={{ paddingTop: 48 }}>
        <div className="section-title"><h2 id="obj-h">Starting points</h2><span className="meta">{objs.length} objectives · one discovery engine</span></div>
        <div className="objectives" data-testid="objective-list">
          {objs.map((o, i) => (
            <Link key={o.key} href={`/explore/${o.key}`} className="objective" data-testid={`objective-${o.key}`}>
              <span className="idx">{String(i + 1).padStart(2, '0')}</span>
              <span><h3>{o.title}</h3><p>{o.summary}</p></span>
              <span className="go" aria-hidden="true">→</span>
            </Link>))}
        </div>
      </section>
      <section className="container" id="products">
        <div className="band">
          <div><p className="eyebrow">Product entry points</p><h2 style={{ fontSize: '1.375rem' }}>Already know the product?</h2></div>
          <ul className="product-list">
            {PRODUCTS.map((p) => (
              <li key={p.key} data-testid={`product-${p.key}`}>
                <h3>{p.name}</h3><p>{p.line}</p>
                <ul className="link-list">{objs.filter((o) => o.products.includes(p.key)).map((o) => <li key={o.key}><Link href={`/explore/${o.key}`}>{o.title}</Link></li>)}</ul>
              </li>))}
          </ul>
        </div>
        <div className="band">
          <div><p className="eyebrow">How it works</p><h2 style={{ fontSize: '1.375rem' }}>From objective to measured outcome</h2></div>
          <ol className="how">
            <li><h3>Describe the outcome</h3><p>Start from the result you need, not a product or a form.</p></li>
            <li><h3>Answer what matters</h3><p>Each question says why it is asked. Unknown is a valid answer.</p></li>
            <li><h3>Review the pathway</h3><p>Recommendation, roadmap and a draft proposal, with assumptions and gaps shown.</p></li>
            <li><h3>Track the result</h3><p>Milestones and the outcome measured against your baseline.</p></li>
          </ol>
        </div>
        <div className="band" style={{ borderBottom: 0 }}>
          <div><p className="eyebrow">Resources</p><h2 style={{ fontSize: '1.375rem' }}>Illustrative examples</h2></div>
          <ul className="list panel">{cases.map((c) => <li key={c.key}><div className="row-between"><h3 style={{ fontSize: '1rem' }}>{c.title}</h3><span className="fictional">Fictional</span></div><p className="small muted" style={{ marginTop: 6 }}>{c.body}</p></li>)}</ul>
        </div>
      </section>
    </Shell>
  )
}
