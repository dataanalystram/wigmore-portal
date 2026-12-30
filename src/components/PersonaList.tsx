'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { Persona } from '@/auth/devPersonas'
import { postJSON, toast } from './client'
export function PersonaList({ personas, next }: { personas: Persona[]; next: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  return (
    <ul className="personas" data-testid="persona-list">
      {personas.map((p) => (
        <li key={p.key}><button type="button" data-testid={`persona-${p.key}`} aria-busy={busy === p.key} onClick={async () => {
          setBusy(p.key); const r = await postJSON('/auth/dev', { persona: p.key }); setBusy(null)
          if (!r.ok) { toast(r.data.error ?? 'Sign-in failed', 'err'); return }
          router.push(p.key === 'ezra' ? '/internal/rules' : p.key === 'avery' ? '/internal/approvals' : next); router.refresh()
        }}>
          <span><strong>{p.name}</strong><span className="xs muted">{p.org}</span></span>
          <span className="r">{p.role}</span><span className="small muted scn">{p.scenario}</span>
          <span aria-hidden="true" className="dim">{busy === p.key ? '…' : '→'}</span>
        </button></li>))}
    </ul>
  )
}
