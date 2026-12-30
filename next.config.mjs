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

// Enforced CSP (the website's is report-only). 'unsafe-inline' scripts: Next.js inline bootstrap has no nonce here yet.
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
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
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'Content-Security-Policy', value: CSP },
      ] },
      { source: '/(workspace|internal|portal-api)/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }, { key: 'X-Robots-Tag', value: 'noindex' }] },
    ]
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
