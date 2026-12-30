import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { StartButton } from '@/components/AskBox'
import { Track } from '@/components/Engagement'
import { Shell } from '@/components/Shell'
import { objective, pathways, questionSet } from '@/portal/config'
import { visibleQuestions } from '@/engine/discovery'
import { canAuthorProposal } from '@/portal/types'

export const dynamic = 'force-dynamic'
export default async function Explore({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const [actor, obj] = await Promise.all([getActor().catch(() => null), objective(key)])
  if (!obj) notFound()
  const [qs, pws] = await Promise.all([questionSet(obj.questionSetKey), pathways()])
  if (!qs) notFound()
  const first = visibleQuestions(qs, {})[0]
  const routes = pws.filter((p) => p.objectiveKeys.includes(obj.key))
  return (
    <Shell actor={actor}>
      {actor && <Track event="page_view" assetKey={`objective_${obj.key}`} />}
      <div className="container page">
        <header className="page-head">
          <p className="eyebrow"><Link href="/#objectives">Starting points</Link> / {obj.title}</p>
          <h1>{obj.title}</h1>
          <p className="lead">{obj.summary}</p>
          <div className="row">{actor && canAuthorProposal(actor) ? <StartButton objectiveKey={obj.key} /> : <Link href={`/sign-in?next=/explore/${obj.key}`} className="btn btn-primary" data-testid="explore-sign-in">Sign in to start</Link>}<span className="small muted">About {qs.questions.length > 10 ? '8–12' : '6–8'} questions · saved as you go</span></div>
        </header>
        <div className="split">
          <div className="stack-lg">
            <section>
              <div className="section-title"><h2>The first question</h2><span className="meta">{qs.title} · v{qs.version}</span></div>
              <div className="panel panel-pad"><h3>{first?.prompt}</h3><p className="small muted" style={{ marginTop: 6 }}>{first?.reason}</p>
                {first?.options && <ul className="ticks" style={{ marginTop: 12 }}>{first.options.map((o) => <li key={o.value}>{o.label}</li>)}</ul>}</div>
            </section>
            <section>
              <div className="section-title"><h2>Where your answers can lead</h2><span className="fictional">Demonstration pathways</span></div>
              <ul className="list panel">{routes.map((p) => <li key={p.key}><h3 style={{ fontSize: '1rem' }}>{p.title}</h3><p className="small muted" style={{ marginTop: 4 }}>{p.why}</p></li>)}</ul>
            </section>
          </div>
          <aside className="panel panel-pad stack-sm">
            <p className="eyebrow">What we will not ask for</p>
            <p className="small muted">Name, email, company size or budget. Your identity comes from sign-in; commercial details come later, only if you ask for a proposal.</p>
          </aside>
        </div>
      </div>
    </Shell>
  )
}
