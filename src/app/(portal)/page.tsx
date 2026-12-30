import Link from 'next/link'
import { getActor } from '@/auth/actor'
import { AskBox } from '@/components/AskBox'
import { Shell } from '@/components/Shell'
import { content, objectives, pathways, questionSet } from '@/portal/config'
import { visibleQuestions } from '@/engine/discovery'
import type { Pathway } from '@/engine/recommend'
import { canAuthorProposal } from '@/portal/types'

export const dynamic = 'force-dynamic'
const PRODUCTS = [
  { key: 'skilljar', name: 'Skilljar', line: 'Customer education and academies.' },
  { key: 'gainsight-cs', name: 'Gainsight CS', line: 'Health scores, success plans and journeys for CSMs.' },
  { key: 'staircase', name: 'Staircase', line: 'Customer intelligence from emails, calls and tickets.' },
]

export default async function Landing() {
  const [actor, objs, cases, edu, pws] = await Promise.all([getActor().catch(() => null), objectives(), content(['case-onboarding', 'case-migration']), questionSet('education'), pathways()])
  const preview = edu ? branchPreview(edu, pws) : null
  return (
    <Shell actor={actor} current="/">
      <section className="hero">
        <div className="hero-grid" aria-hidden="true" />
        <div className="container hero-layout"><div>
          <p className="eyebrow">Wigmore · customer success and education services</p>
          <h1>What would you like to achieve today?</h1>
          <p className="lead muted" style={{ marginTop: 20, maxWidth: 640, fontSize: '1.125rem' }}>Describe the outcome in your own words or pick a starting point. We ask only what a recommendation needs, and your answers are saved as you go.</p>
          <AskBox signedIn={!!actor} canStart={!!actor && canAuthorProposal(actor)} />
          {actor && <p className="small muted" style={{ marginTop: 16 }} data-testid="signed-in-note">Signed in as {actor.name}. <Link href="/workspace" className="arrow-link" style={{ borderBottom: '1px solid var(--line-2)' }}>Go to your workspace</Link></p>}
        </div>
        {preview && (
          // Rendered from the live published configuration (question set + pathways), not a static illustration.
          <aside className="hero-preview" aria-labelledby="pv-h" data-testid="pathway-preview">
            <div className="pv-head"><p className="eyebrow">How discovery adapts</p><span className="fictional">Seeded demo logic</span></div>
            <h2 id="pv-h">{objs.find((o) => o.key === 'improve-education')?.title ?? 'Customer education'}</h2>
            <p className="pv-q"><span className="mono xs dim">Q1</span> {preview.question}</p>
            <ol className="pv-branches">
              {preview.branches.map((b) => (
                <li key={b.value} data-testid={`preview-branch-${b.value}`}>
                  <span className="pv-answer">{b.answer}</span>
                  <span className="pv-route"><strong>{b.pathway ?? 'Consultant follow-up'}</strong>
                    <span className="xs dim">{b.followUps} follow-up question{b.followUps === 1 ? '' : 's'}{b.stages ? ` · ${b.stages} roadmap stages · ${b.effortDays} effort days (estimate)` : ''}</span></span>
                </li>))}
              <li data-testid="preview-branch-unknown"><span className="pv-answer">Not sure</span><span className="pv-route"><strong>Kept as unknown</strong><span className="xs dim">Shared questions only; a consultant validates before anything is proposed</span></span></li>
            </ol>
            <Link href="/explore/improve-education" className="pv-link" data-testid="preview-explore">See every question and why it is asked →</Link>
          </aside>)}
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

/** Branches of the education set's first question: where each answer routes and how many questions it adds. */
function branchPreview(qs: NonNullable<Awaited<ReturnType<typeof questionSet>>>, pws: Pathway[]) {
  const first = visibleQuestions(qs, {})[0]
  if (!first?.options) return null
  const shared = new Set(visibleQuestions(qs, {}).map((q) => q.qid))
  const branches = first.options.map((o) => {
    const answers = { [first.qid]: { state: 'answered' as const, value: o.value } }
    const extra = visibleQuestions(qs, answers).filter((q) => !shared.has(q.qid)).length
    const pw = pws.find((p) => p.objectiveKeys.includes('improve-education') && p.conditions && 'q' in p.conditions && p.conditions.q === first.qid && p.conditions.op === 'eq' && p.conditions.value === o.value)
    return { value: o.value, answer: o.label, pathway: pw?.title ?? null, followUps: extra, stages: pw?.roadmap.length ?? 0, effortDays: pw?.roadmap.reduce((n, s) => n + s.effortDays, 0) ?? 0 }
  })
  return { question: first.prompt, branches }
}
