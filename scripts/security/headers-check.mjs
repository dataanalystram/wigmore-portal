/**
 * HTTP security headers and CSP over the wire (prompt §19 "secure headers and a suitable CSP"), against a running
 * PRODUCTION-profile server. Fails (exit 1) on any missing or weak header. Usage: BASE=http://localhost:3000 node scripts/security/headers-check.mjs
 * Portal pages must carry a per-request nonce policy with 'strict-dynamic' and no script 'unsafe-inline' (src/proxy.ts);
 * Payload's admin and REST API (/admin, /api) keep the static admin policy from next.config.mjs (documented exception).
 */
const BASE = process.env.BASE ?? 'http://localhost:3000'
const fails = []
const ok = []
const expect = (cond, msg) => (cond ? ok : fails).push(msg)
const get = (path, init = {}) => fetch(`${BASE}${path}`, { redirect: 'manual', ...init })
const directives = (csp) => Object.fromEntries((csp ?? '').split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v] }))

function common(path, r) {
  const h = (k) => r.headers.get(k)
  expect(h('x-content-type-options') === 'nosniff', `${path}: X-Content-Type-Options nosniff (${h('x-content-type-options')})`)
  expect(h('referrer-policy') === 'strict-origin-when-cross-origin', `${path}: Referrer-Policy (${h('referrer-policy')})`)
  expect(/max-age=\d{8,}/.test(h('strict-transport-security') ?? ''), `${path}: HSTS max-age ≥ 1 year (${h('strict-transport-security')})`)
  expect(h('x-frame-options') === 'DENY', `${path}: X-Frame-Options DENY (${h('x-frame-options')})`)
  expect(/camera=\(\)/.test(h('permissions-policy') ?? ''), `${path}: Permissions-Policy (${h('permissions-policy')})`)
  expect(h('cross-origin-opener-policy') === 'same-origin', `${path}: Cross-Origin-Opener-Policy same-origin (${h('cross-origin-opener-policy')})`)
  expect(h('cross-origin-resource-policy') === 'same-origin', `${path}: Cross-Origin-Resource-Policy same-origin (${h('cross-origin-resource-policy')})`)
  expect(h('x-permitted-cross-domain-policies') === 'none', `${path}: X-Permitted-Cross-Domain-Policies none (${h('x-permitted-cross-domain-policies')})`)
  expect(/usb=\(\)/.test(h('permissions-policy') ?? '') && /display-capture=\(\)/.test(h('permissions-policy') ?? ''), `${path}: Permissions-Policy also denies usb and display-capture`)
  expect(!h('x-powered-by'), `${path}: no X-Powered-By (${h('x-powered-by')})`)
  const csp = h('content-security-policy')
  const d = directives(csp)
  expect(!!csp, `${path}: Content-Security-Policy present`)
  expect(d['default-src']?.join(' ') === "'self'", `${path}: default-src 'self'`)
  for (const [k, v] of [['object-src', "'none'"], ['base-uri', "'self'"], ['frame-ancestors', "'none'"], ['form-action', "'self'"]]) expect(d[k]?.join(' ') === v, `${path}: ${k} ${v} (${d[k]?.join(' ')})`)
  expect(!(d['script-src'] ?? []).includes("'unsafe-eval'"), `${path}: no 'unsafe-eval' in a production build`)
  if ((csp ?? '').split(';').some((x) => x.trim().startsWith('report-only'))) fails.push(`${path}: policy is report-only`)
  return d
}

async function portalPage(path, wantStatus) {
  const r = await get(path)
  expect(r.status === wantStatus, `${path}: HTTP ${r.status} (want ${wantStatus})`)
  const d = common(path, r)
  const script = d['script-src'] ?? []
  const nonce = script.find((x) => x.startsWith("'nonce-"))?.slice(7, -1)
  expect(!!nonce && nonce.length >= 16, `${path}: script-src carries a nonce`)
  expect(script.includes("'strict-dynamic'"), `${path}: script-src 'strict-dynamic'`)
  expect(!script.includes("'unsafe-inline'"), `${path}: no script 'unsafe-inline' (${script.join(' ')})`)
  // Security pass F7: <style> elements need 'self' or the nonce; only style ATTRIBUTES may be inline.
  const styleElem = d['style-src-elem'] ?? []
  expect(styleElem.length > 0 && !styleElem.includes("'unsafe-inline'") && styleElem.includes(`'nonce-${nonce}'`), `${path}: style-src-elem without 'unsafe-inline', with the response nonce (${styleElem.join(' ')})`)
  expect((d['style-src-attr'] ?? []).join(' ') === "'unsafe-inline'", `${path}: style-src-attr 'unsafe-inline' only (${(d['style-src-attr'] ?? []).join(' ')})`)
  const html = await r.text()
  const tags = html.match(/<script\b[^>]*>/g) ?? []
  const bare = tags.filter((t) => !t.includes(`nonce="${nonce}"`))
  expect(tags.length > 0 && bare.length === 0, `${path}: all ${tags.length} <script> tags carry the response nonce (${bare.length} without: ${bare.slice(0, 2).join(' ')})`)
  const styles = (html.match(/<style\b[^>]*>/g) ?? []).filter((t) => !t.includes(`nonce="${nonce}"`))
  expect(styles.length === 0, `${path}: no inline <style> element without the nonce (${styles.length}: ${styles.slice(0, 2).join(' ')})`)
  return nonce
}

const n1 = await portalPage('/', 200)
const n2 = await portalPage('/', 200)
expect(n1 && n2 && n1 !== n2, '/: a fresh nonce per response')
await portalPage('/sign-in', 200)
await portalPage('/explore/improve-education', 200)
await portalPage('/this-route-does-not-exist', 404)

// Redirects and API answers carry the same baseline headers; signed-in areas are never cached.
const ws = await get('/workspace')
expect([302, 303, 307, 308].includes(ws.status) || ws.status === 200, `/workspace (anonymous): redirect or streamed redirect (HTTP ${ws.status})`)
common('/workspace', ws)
expect(/no-store/.test(ws.headers.get('cache-control') ?? ''), `/workspace: Cache-Control no-store (${ws.headers.get('cache-control')})`)
expect(/noindex/.test(ws.headers.get('x-robots-tag') ?? ''), `/workspace: X-Robots-Tag noindex`)
const api = await get('/portal-api/classify', { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'reduce churn' }) })
expect(api.status === 200, `/portal-api/classify: HTTP ${api.status}`)
common('/portal-api/classify', api)
expect(/no-store/.test(api.headers.get('cache-control') ?? ''), `/portal-api/classify: Cache-Control no-store (${api.headers.get('cache-control')})`)
const refused = await get('/portal-api/classify', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })
expect(refused.status === 403, `/portal-api/classify cross-origin: HTTP ${refused.status}`)
common('/portal-api/classify (refused)', refused)

// Payload admin and REST API: static admin policy (documented exception), same baseline headers.
for (const p of ['/admin', '/api/users/me']) { const r = await get(p); common(p, r); expect(r.status < 500, `${p}: HTTP ${r.status}`) }

for (const m of ok) console.log(`  ok   ${m}`)
for (const m of fails) console.log(`  FAIL ${m}`)
console.log(`headers-check: ${ok.length} passed, ${fails.length} failed`)
process.exit(fails.length ? 1 : 0)
