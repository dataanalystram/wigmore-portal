import Link from 'next/link'
import type { ReactNode } from 'react'
import { devPersonasEnabled } from '@/auth/devPersonas'
import type { Actor } from '@/portal/types'
import { has } from '@/portal/types'
import { SignOut, Toasts } from './client'

const ROLE_LABEL: Record<string, string> = { prospect: 'Prospect', customer: 'Customer', gainsight_ae: 'Gainsight AE', consultant: 'Wigmore consultant', partner: 'Partner', approver: 'Commercial approver', experience_admin: 'Experience admin' }

/** Navigation shows only areas the actor's role and grants make relevant (prompt §9, board 03). */
export function navFor(a: Actor | null): { href: string; label: string; testId: string }[] {
  if (!a) return [{ href: '/#objectives', label: 'Objectives', testId: 'nav-objectives' }, { href: '/#products', label: 'Products', testId: 'nav-products' }]
  const n: { href: string; label: string; testId: string }[] = []
  if (!has(a, 'experience_admin')) n.push({ href: '/workspace', label: 'Overview', testId: 'nav-overview' })
  if (!has(a, 'experience_admin', 'partner')) n.push({ href: '/workspace/actions', label: 'Actions', testId: 'nav-actions' })
  if (has(a, 'consultant', 'gainsight_ae')) n.push({ href: '/internal', label: 'Customers', testId: 'nav-customers' })
  if (has(a, 'approver')) n.push({ href: '/internal/approvals', label: 'Approvals', testId: 'nav-approvals' })
  if (has(a, 'experience_admin')) n.push({ href: '/internal/rules', label: 'Rules', testId: 'nav-rules' }, { href: '/admin', label: 'Configuration', testId: 'nav-admin' })
  if (has(a, 'consultant', 'approver', 'gainsight_ae', 'experience_admin')) n.push({ href: '/internal/evidence', label: 'Evidence', testId: 'nav-evidence' })
  if (!has(a, 'experience_admin')) n.push({ href: '/workspace/messages', label: 'Messages', testId: 'nav-messages' })
  n.push({ href: '/#objectives', label: 'Objectives', testId: 'nav-objectives' }, { href: '/workspace/account', label: 'Account', testId: 'nav-account' })
  return n
}

export function Shell({ actor, current, children }: { actor: Actor | null; current?: string; children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {devPersonasEnabled() && <div className="dev-banner" data-testid="dev-banner">Development build · fictional demo data · persona sign-in enabled</div>}
      <header className="site-header">
        <div className="container nav">
          <Link href="/" className="brand" data-testid="brand"><b>Wigmore</b><span>Customer portal</span></Link>
          <nav aria-label="Primary"><ul className="nav-links">
            {navFor(actor).map((l) => <li key={l.href}><Link href={l.href} data-testid={l.testId} aria-current={current === l.href ? 'page' : undefined}>{l.label}</Link></li>)}
          </ul></nav>
          <div className="nav-end">
            {actor ? (<><div className="who" data-testid="who"><strong>{actor.name}</strong><span>{actor.roles.map((r) => ROLE_LABEL[r] ?? r).join(' · ')}</span></div><SignOut /></>)
              : <Link href="/sign-in" className="btn btn-secondary btn-sm" data-testid="sign-in-link">Sign in</Link>}
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="footer"><div className="container"><span>Wigmore IT Labs · portal prototype</span><span>Demo organisations, people, prices and results are fictional.</span></div></footer>
      <Toasts />
    </>
  )
}
