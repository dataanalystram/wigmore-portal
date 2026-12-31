'use client'
/**
 * Payload admin provider (M11 item 5, DR-M11-5): load Monaco, Payload's JSON/code field editor, from the self-hosted
 * copy in /vendor/monaco/vs (scripts/vendor-monaco.mjs) so the admin CSP can stay script-src 'self'.
 *
 * Why not loader.config(): @payloadcms/ui ships @monaco-editor/react and its loader INLINED in its prebuilt client bundle,
 * so a config call on our copy never reaches the instance Payload uses, which then fetches cdn.jsdelivr.net (blocked).
 * That loader does use `window.monaco` when it is already present, so this provider puts it there first and renders
 * the admin only once it is (a short wait on the first admin page; later navigations keep the provider mounted).
 * If the self-hosted copy cannot load, the admin still renders (its JSON fields then show Payload's own load error).
 */
import { useEffect, useState, type ReactNode } from 'react'

const VS = '/vendor/monaco/vs'
type AmdRequire = ((deps: string[], ok: (m: unknown) => void, err: (e: unknown) => void) => void) & { config: (c: unknown) => void }
type MonacoWindow = { monaco?: { editor?: unknown }; require?: AmdRequire }
let loading: Promise<void> | null = null

function loadMonaco(): Promise<void> {
  const w = window as unknown as MonacoWindow
  if (w.monaco?.editor) return Promise.resolve()
  return (loading ??= new Promise<void>((resolve) => {
    const s = document.createElement('script')
    s.src = `${VS}/loader.js`
    s.onerror = () => resolve()
    s.onload = () => {
      const req = w.require
      if (!req) { resolve(); return }
      req.config({ paths: { vs: VS } })
      req(['vs/editor/editor.main'], (loaded) => {
        const m = (loaded as { m?: unknown })?.m ?? loaded
        if (!w.monaco && m) w.monaco = m as MonacoWindow['monaco']
        resolve()
      }, () => resolve())
    }
    document.body.appendChild(s)
  }))
}

export function MonacoLocal({ children }: { children?: ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => { let live = true; void loadMonaco().then(() => { if (live) setReady(true) }); return () => { live = false } }, [])
  return ready ? <>{children}</> : <div aria-busy="true" style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>Loading the configuration editor…</div>
}
