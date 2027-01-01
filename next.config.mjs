import { withPayload } from '@payloadcms/next/withPayload'

/**
 * Build-time guard for the development persona switcher (ADR-008, prompt §19): it is compiled in only when
 * PORTAL_DEV_PERSONAS=enabled at BUILD time, and the build REFUSES to run with it for a production environment.
 */
const devPersonas = process.env.PORTAL_DEV_PERSONAS === 'enabled' ? 'enabled' : 'disabled'
const prodEnv = process.env.PORTAL_ENV === 'production' || process.env.VERCEL_ENV === 'production'
if (devPersonas === 'enabled' && prodEnv) {
  throw new Error('Refusing to build: PORTAL_DEV_PERSONAS=enabled is not allowed when PORTAL_ENV/VERCEL_ENV is production')
}

// Static CSP for Payload's admin UI and REST API only (/admin, /api). Every portal page gets a per-request NONCE policy
// without 'unsafe-inline' scripts from src/proxy.ts. Payload's admin is third-party code we do not control.
const ADMIN_CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  // Monaco (Payload's JSON field editor, self-hosted under /vendor/monaco) starts its language worker from a blob: URL.
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.TURBOPACK_ROOT ? { turbopack: { root: process.env.TURBOPACK_ROOT } } : {}),
  env: { PORTAL_DEV_PERSONAS: devPersonas, PORTAL_ENV: process.env.PORTAL_ENV ?? 'local' },
  typescript: { ignoreBuildErrors: false },
  poweredByHeader: false,
  // Memory-constrained sandboxes only (docs/adr/0004): one build worker and webpack memory optimisations.
  ...(process.env.LOW_MEM_BUILD === '1' ? { experimental: { cpus: 1, workerThreads: false, webpackMemoryOptimizations: true } } : {}),
  images: { unoptimized: true }, // no next/image optimiser: avoids the Dec 2026 image DoS advisories (docs/adr/0003)
  async headers() {
    return [
      { source: '/:path*', headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()' },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        // Security pass: no other site may embed the portal's responses (scripts, JSON, images) as subresources.
        { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
      ] },
      { source: '/(admin|api)', headers: [{ key: 'Content-Security-Policy', value: ADMIN_CSP }] },
      { source: '/(admin|api)/:path*', headers: [{ key: 'Content-Security-Policy', value: ADMIN_CSP }] },
      { source: '/(workspace|internal|portal-api)/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }, { key: 'X-Robots-Tag', value: 'noindex' }] },
    ]
  },
}

const config = withPayload(nextConfig, { devBundleServerPackages: false })
// withPayload switches off the Turbopack server fast-refresh experiment, which only matters for `next dev`; in
// production builds it only printed an "Experiments (use with caution)" notice in the CI build log.
if (process.env.NODE_ENV === 'production' && config.experimental && 'turbopackServerFastRefresh' in config.experimental) delete config.experimental.turbopackServerFastRefresh
export default config
