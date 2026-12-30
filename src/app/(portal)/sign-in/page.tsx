import { devPersonasEnabled, PERSONAS } from '@/auth/devPersonas'
import { kc } from '@/auth/keycloak'
import { getActor } from '@/auth/actor'
import { Shell } from '@/components/Shell'
import { PersonaList } from '@/components/PersonaList'

export const dynamic = 'force-dynamic'
export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const sp = await searchParams
  const actor = await getActor().catch(() => null)
  const next = sp.next && /^\/(?!\/)[\w\-/]*$/.test(sp.next) ? sp.next : '/workspace'
  return (
    <Shell actor={actor}>
      <div className="container page">
        <header className="page-head"><p className="eyebrow">Sign in</p><h1>Sign in to your workspace</h1>
          <p className="lead">Access is granted per organisation. A role on its own never opens another customer’s workspace.</p></header>
        {sp.error && <div className="callout risk" role="alert" style={{ marginBottom: 24 }}><h4>Sign-in did not complete</h4><p>Your session may have expired. Start again.</p></div>}
        <div className="stack-lg">
          {kc.enabled() && <a className="btn btn-primary" href="/auth/keycloak" data-testid="keycloak-sign-in">Continue with Wigmore ID</a>}
          {devPersonasEnabled() ? (
            <section><div className="section-title"><h2>Demo personas</h2><span className="fictional">Development build only</span></div>
              <PersonaList personas={PERSONAS} next={next} /></section>
          ) : !kc.enabled() && <div className="empty"><h3>Sign-in is not configured</h3><p>Set the Keycloak variables (see README) to enable Wigmore ID sign-in.</p></div>}
        </div>
      </div>
    </Shell>
  )
}
