import { redirect } from 'next/navigation'
import { getActor } from '@/auth/actor'
import { Prefs } from '@/components/Prefs'
import { Shell } from '@/components/Shell'
export const dynamic = 'force-dynamic'
export const metadata = { title: 'Account' }
export default async function Account() {
  const actor = await getActor()
  if (!actor) redirect('/sign-in?next=/workspace/account')
  return (
    <Shell actor={actor} current="/workspace/account">
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Account and preferences</p><h1>{actor.name}</h1><p className="lead">Roles: {actor.roles.join(', ')} · access to {actor.orgIds.length} organisation{actor.orgIds.length === 1 ? '' : 's'}{actor.journeyIds.length ? ` and ${actor.journeyIds.length} shared journey` : ''}.</p></header>
        <section className="stack"><h2 style={{ fontSize: '1.375rem' }}>Communication</h2><Prefs serviceEmail={actor.preferences.serviceEmail === true} /></section>
      </div>
    </Shell>
  )
}
