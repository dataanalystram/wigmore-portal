import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { RuleConsole } from '@/components/RuleConsole'
import { Shell } from '@/components/Shell'
import { listRules } from '@/portal/rulesAdmin'
import { has } from '@/portal/types'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Personalisation rules' }
export default async function Rules() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/internal/rules')
  if (!has(actor, 'experience_admin')) redirect('/workspace')
  const rows = await listRules(actor)
  return (
    <Shell actor={actor} current="/internal/rules">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Experience configuration · personalisation rules</p><h1>Rules</h1>
          <p className="lead">Edit as a draft, simulate against synthetic context, then publish. Every publish creates a new immutable version that decision logs record. Full field editing is in <a href="/admin/collections/personalization-rules" style={{ borderBottom: '1px solid var(--line-2)' }}>Payload</a>.</p></header>
        <RuleConsole rows={rows as never} />
      </div>
    </Shell>
  )
}
