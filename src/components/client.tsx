'use client'
/** Client-side helpers: JSON POST, a loading-aware action button, toasts (role=status) and sign-out. */
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'

export async function postJSON<T = unknown>(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string; detail?: unknown } }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' })
  const data = await r.json().catch(() => ({}))
  return { ok: r.ok, status: r.status, data }
}
export const toast = (message: string, kind: 'ok' | 'err' = 'ok') => window.dispatchEvent(new CustomEvent('portal-toast', { detail: { message, kind } }))

export function Toasts() {
  const [items, setItems] = useState<{ id: number; message: string; kind: string }[]>([])
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { message: string; kind: string }
      const id = Date.now() + Math.random()
      setItems((x) => [...x.slice(-2), { id, ...d }])
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4200)
    }
    window.addEventListener('portal-toast', on)
    return () => window.removeEventListener('portal-toast', on)
  }, [])
  return (
    <div className="toast-region" role="status" aria-live="polite" data-testid="toast-region">
      {items.map((i) => <div key={i.id} className={`toast ${i.kind === 'err' ? 'err' : ''}`}>{i.message}</div>)}
    </div>
  )
}

export function ActionButton({ url, body, children, className = 'btn btn-primary', testId, done, navigate, confirmText, disabled }:
  { url: string; body?: unknown; children: ReactNode; className?: string; testId: string; done?: string; navigate?: string | ((data: any) => string); confirmText?: string; disabled?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <button type="button" className={className} data-testid={testId} data-loading={busy} aria-busy={busy} disabled={disabled}
      onClick={async () => {
        if (confirmText && !window.confirm(confirmText)) return
        setBusy(true)
        const r = await postJSON(url, body ?? {})
        setBusy(false)
        if (!r.ok) { toast(r.data.error ?? 'That did not work.', 'err'); return }
        if (done) toast(done)
        if (navigate) router.push(typeof navigate === 'function' ? navigate(r.data) : navigate)
        else router.refresh()
      }}>{children}</button>
  )
}

export function SignOut() {
  const router = useRouter()
  return <button type="button" className="btn btn-ghost btn-sm" data-testid="sign-out" onClick={async () => { await postJSON('/auth/sign-out', {}); router.push('/'); router.refresh() }}>Sign out</button>
}
