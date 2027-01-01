import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { CONSENT_COOKIE, performanceGranted } from '@/lib/consent'
import { getActor } from '@/auth/actor'
import { ConsentPrefs, Prefs } from '@/components/Prefs'
import { Shell } from '@/components/Shell'
import { SignOutEverywhere } from '@/components/client'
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
        <section className="stack" style={{ marginTop: 'var(--s-6)' }}><h2 style={{ fontSize: '1.375rem' }}>Personalisation and cookies</h2><ConsentPrefs granted={performanceGranted((await cookies()).get(CONSENT_COOKIE)?.value)} /></section>
        <section className="stack" style={{ marginTop: 'var(--s-6)' }} data-testid="sessions"><h2 style={{ fontSize: '1.375rem' }}>Sessions</h2><p className="small muted">Signing out ends this session on the server, so a copy of it stops working at once. If you signed in on a shared or lost device, end every session.</p><div><SignOutEverywhere /></div></section>
      </div>
    </Shell>
  )
}
