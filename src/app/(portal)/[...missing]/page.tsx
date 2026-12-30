import { notFound } from 'next/navigation'
/**
 * Unmatched URLs render the uniform "not available" page per request instead of the build-time /_not-found HTML,
 * so the response carries this request's CSP nonce (src/proxy.ts; headers-check found the static 404's scripts
 * without a nonce in CI run 52828867636). /admin and /api keep their own, more specific routes.
 */
export const dynamic = 'force-dynamic'
export default function Missing(): never {
  notFound()
}
