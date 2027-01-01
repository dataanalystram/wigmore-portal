'use client'
/** Client-side helpers: JSON POST, a loading-aware action button, toasts (role=status) and sign-out. */
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export async function postJSON<T = unknown>(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string; detail?: unknown } }> {
  // A request that never got an answer (offline, or cancelled because the person navigated away: Firefox rejects it with
  // "NetworkError when attempting to fetch resource", run 52890430573) is a failed save, not an uncaught exception.
  let r: Response
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }) }
  catch { return { ok: false, status: 0, data: { error: 'Not saved. Check your connection and try again.' } as T & { error?: string; detail?: unknown } } }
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
    // Marks the page interactive (React has attached its handlers): tests wait for it instead of racing hydration.
    document.documentElement.setAttribute('data-hydrated', '')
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

/**
 * M12: end every session of this person (other browsers and devices too), server-side (portal.sessions). Copies of any
 * of those cookies are refused from the next request. Confirms in words, then signs out here as well.
 */
export function SignOutEverywhere() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return <button type="button" className="btn btn-secondary btn-sm" data-testid="sign-out-everywhere" data-loading={busy} disabled={busy} onClick={async () => {
    setBusy(true)
    const r = await postJSON('/auth/sign-out', { everywhere: true })
    setBusy(false)
    if (!r.ok) { toast(r.data.error ?? 'Other sessions could not be ended. Try again.', 'err'); return }
    toast('Signed out on every device'); router.push('/'); router.refresh()
  }}>Sign out everywhere</button>
}

export function SignOut() {
  const router = useRouter()
  return <button type="button" className="btn btn-ghost btn-sm" data-testid="sign-out" onClick={async () => { await postJSON('/auth/sign-out', {}); router.push('/'); router.refresh() }}>Sign out</button>
}

/**
 * Horizontally scrolling tab strip with a visible hint on narrow screens: a fade and a chevron appear on the side that
 * has more tabs, and the current tab is scrolled into view on load (design review: phones gave no sign of more tabs).
 */
export function ScrollTabs({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setMore({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 })
    const cur = el.querySelector<HTMLElement>('[aria-current="page"]') // scroll the strip only, never the page
    if (cur && cur.offsetLeft + cur.offsetWidth > el.clientWidth) el.scrollLeft = cur.offsetLeft - 24
    update()
    el.addEventListener('scroll', update, { passive: true }); window.addEventListener('resize', update)
    return () => { el.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [])
  return (
    <div className="tabs-wrap" data-more-left={more.left} data-more-right={more.right} data-testid="tabs-wrap">
      <nav ref={ref} className="tabs" aria-label={label}>{children}</nav>
      <span className="tabs-hint" aria-hidden="true">›</span>
    </div>
  )
}
