import { NextResponse, type NextRequest } from 'next/server'

/**
 * Per-request nonce Content-Security-Policy for every portal page (prompt §19 "secure headers and a suitable CSP").
 * Replaces the earlier static policy that needed script-src 'unsafe-inline': Next.js reads the nonce from the request
 * CSP header and puts it on its own scripts, and 'strict-dynamic' lets only those scripts load further chunks.
 * Pages must render dynamically for this to work (the root layout awaits connection()).
 * Payload's admin and REST API (/admin, /api) keep the static policy from next.config.mjs: Payload's admin UI is
 * third-party code we do not control (docs/WORKFLOW.md gap table, G-CSP-ADMIN).
 * Checked over the wire by scripts/security/headers-check.mjs in CI, and in a real browser by the e2e console check.
 */
function cspFor(nonce: string, dev = process.env.NODE_ENV === 'development') {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // Security pass (docs/SECURITY-REVIEW.md F7): <style> elements and stylesheets need 'self' or this response's nonce, so an
    // injected <style> (CSS attribute-selector exfiltration) is refused. Inline style ATTRIBUTES stay allowed by
    // style-src-attr: ~100 React style={{…}} props, some computed per render, so hashes cannot list them; an attribute
    // carries no selectors and cannot run code. style-src keeps 'unsafe-inline' only as the fallback for browsers without
    // CSP Level 3 (-elem/-attr), which ignore the two directives below; CSP3 browsers use them instead.
    "style-src 'self' 'unsafe-inline'",
    `style-src-elem 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID())
  const csp = cspFor(nonce)
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', csp)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  matcher: [{
    source: '/((?!api|admin|_next/static|_next/image|favicon.ico).*)',
    missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }],
  }],
}
