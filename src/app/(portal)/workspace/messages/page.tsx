import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { Shell } from '@/components/Shell'
import { ago, Empty, Status } from '@/components/ui'
import { messages } from '@/portal/services'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Messages' }
export default async function Messages() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace/messages')
  const items = await messages(actor)
  const seen = new Map<string, number>() // stable, unique test ids: first message of a template keeps the bare key
  const tid = (k: string) => { const n = seen.get(k) ?? 0; seen.set(k, n + 1); return n ? `message-${k}-${n + 1}` : `message-${k}` }
  return (
    <Shell actor={actor} current="/workspace/messages">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Messages and notifications</p><h1>Messages</h1>
          <p className="lead">Portal and internal notifications for you. Email appears here as a preview only: nothing is sent from this prototype.</p></header>
        {items.length === 0 ? <Empty title="Nothing waiting" testId="empty-messages">Notifications appear when a proposal needs review, a milestone slips or an approval is recorded.</Empty> : (
          <ul className="list panel" data-testid="message-list">{items.map((m: any) => (
            <li key={m.id} data-testid={tid(m.template_key)} data-template={m.template_key}><div className="row-between"><strong>{m.subject}</strong><span className="row"><span className="meta">{m.channel}</span><Status s={m.status} /></span></div>
              <p className="small muted" style={{ marginTop: 4 }}>{m.body}</p>
              <p className="xs dim mono" style={{ marginTop: 6 }}>{ago(m.created_at)}{m.rule_id ? ` · ${m.rule_id} v${m.rule_version}` : ''}{m.reason ? ` · ${m.reason}` : ''}</p></li>))}</ul>)}
      </div>
    </Shell>
  )
}
