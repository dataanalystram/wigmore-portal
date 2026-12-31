'use client'
/**
 * Payload admin provider: point Monaco (Payload's JSON/code field editor) at the self-hosted copy in /vendor/monaco/vs
 * (scripts/vendor-monaco.mjs) instead of cdn.jsdelivr.net, so the admin CSP stays script-src 'self'. Renders nothing else.
 */
import { loader } from '@monaco-editor/react'
import type { ReactNode } from 'react'

loader.config({ paths: { vs: '/vendor/monaco/vs' } })

export function MonacoLocal({ children }: { children?: ReactNode }) {
  return <>{children}</>
}
