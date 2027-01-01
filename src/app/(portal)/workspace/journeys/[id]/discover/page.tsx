import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { ChatDiscovery } from '@/components/ChatDiscovery'
import { Discovery } from '@/components/Discovery'
import { Shell } from '@/components/Shell'
import { loadJourney } from '@/portal/services'
import { canContribute } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Discovery' }
export default async function Discover({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; mode?: string }> }) {
  const { id } = await params
  // "Correct" on the summary links here with ?q=<qid>: open that question. Only a qid of this set is honoured (the runner
  // ignores anything it cannot find among the visible questions); otherwise the saved position.
  // ?mode=chat shows the same journey as a conversation (M11): same answers, same endpoint, no second assessment.
  const { q, mode } = await searchParams
  const chat = mode === 'chat'
  const wanted = typeof q === 'string' && /^[a-z0-9_]{1,64}$/.test(q) ? q : null
  const actor = await getActor()
  if (!actor) redirect(`/sign-in?next=/workspace/journeys/${id}/discover`)
  const d = await loadJourney(actor, id)
  if (!d) notFound()
  const locked = !canContribute(actor) || !['discover', 'clarify', 'recommend', 'validate'].includes(d.journey.stage)
  return (
    <Shell actor={actor}>
      <div className="container page">
        <header className="page-head">
          <p className="eyebrow"><Link href={`/workspace/journeys/${id}`}>{d.journey.org_name}</Link> / Discovery</p>
          <h1>{d.objective?.title ?? d.journey.objective_key}</h1>
          {d.journey.objective_text && <p className="lead">“{d.journey.objective_text}”</p>}
        </header>
        {locked && <div className="callout" style={{ marginBottom: 24 }} data-testid="discovery-locked"><h4>Read only</h4><p>Answers are locked once a proposal is in commercial review, or your role views this journey without editing.</p></div>}
        <nav className="mode-switch" aria-label="How to answer" data-testid="mode-switch">
          <Link href={`/workspace/journeys/${id}/discover${wanted ? `?q=${wanted}` : ''}`} aria-current={!chat ? 'page' : undefined} data-testid="mode-form" scroll={false}>Form</Link>
          <Link href={`/workspace/journeys/${id}/discover?mode=chat${wanted ? `&q=${wanted}` : ''}`} aria-current={chat ? 'page' : undefined} data-testid="mode-chat" scroll={false}>Conversation</Link>
        </nav>
        {chat
          ? <ChatDiscovery key="chat" journeyId={id} qs={d.qs} initial={d.answers} startAt={wanted ?? d.journey.current_qid} locked={locked} />
          : <Discovery key="form" journeyId={id} qs={d.qs} initial={d.answers} startAt={wanted ?? d.journey.current_qid} locked={locked} />}
      </div>
    </Shell>
  )
}
