/**
 * Self-host the Monaco editor for Payload's admin JSON/code fields (M11 item 5, docs/WORKFLOW.md G-CSP-ADMIN).
 * @monaco-editor/loader fetches Monaco from cdn.jsdelivr.net by default, which the admin CSP (script-src 'self') blocks,
 * leaving every JSON field (conditions, actions, visibleWhen) on a loading shimmer. Instead of opening the CSP to a CDN,
 * the copy of monaco-editor already in node_modules (a dependency of @payloadcms/ui) is served from /vendor/monaco/vs.
 * Runs on npm install/ci (postinstall). Output is gitignored.
 */
import { cpSync, existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
// monaco-editor's package "exports" hide package.json, so look for the installed package directory itself.
const candidates = [path.resolve('node_modules', 'monaco-editor')]
try { const entry = require.resolve('monaco-editor'); candidates.push(entry.slice(0, entry.lastIndexOf(`${path.sep}monaco-editor${path.sep}`) + `${path.sep}monaco-editor`.length)) } catch { /* not resolvable as a module */ }
const src = candidates.map((d) => path.join(d, 'min', 'vs')).find((d) => existsSync(path.join(d, 'loader.js'))) ?? null
if (!src || !existsSync(path.join(src, 'loader.js'))) {
  console.error('vendor-monaco: monaco-editor/min/vs not found; the Payload admin JSON editors would not load')
  process.exit(1)
}
const dest = path.resolve('public', 'vendor', 'monaco', 'vs')
rmSync(dest, { recursive: true, force: true })
cpSync(src, dest, { recursive: true })
console.log(`vendor-monaco: ${path.relative(process.cwd(), src)} -> public/vendor/monaco/vs`)
