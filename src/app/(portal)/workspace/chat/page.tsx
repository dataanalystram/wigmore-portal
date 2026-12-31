import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { ChatStart } from '@/components/ChatStart'
import { Shell } from '@/components/Shell'
import { objectives } from '@/portal/config'
import { canAuthorProposal } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Start a conversation' }
/** Conversation entry (M11): reached from the ask box ("Talk it through instead"), prefilled with what was typed there. */
export default async function ChatEntry({ searchParams }: { searchParams: Promise<{ text?: string }> }) {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace/chat')
  if (!canAuthorProposal(actor)) redirect('/workspace')
  const sp = await searchParams
  const text = typeof sp.text === 'string' ? sp.text.slice(0, 500) : ''
  const objs = (await objectives()).map((o) => ({ key: o.key, title: o.title }))
  return (
    <Shell actor={actor}>
      <div className="container page">
        <header className="page-head"><p className="eyebrow"><Link href="/workspace">Overview</Link> / Conversation</p><h1>Talk it through</h1>
          <p className="lead">The same discovery as the form, one question at a time in your own words. You can switch to the form at any point without losing an answer.</p></header>
        <ChatStart objectives={objs} initialText={text} />
      </div>
    </Shell>
  )
}
