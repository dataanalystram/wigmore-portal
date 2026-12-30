# ADR 0002: Mutations through Route Handlers with an explicit Origin check

Status: Accepted (30 Dec 2026).

## Context
Every customer action (save an answer, submit or approve a proposal, record an outcome) is a cookie-authenticated POST.

Sources checked on 30 Dec 2026:
- Next.js docs, Server Actions: the CSRF check compares Origin with Host / X-Forwarded-Host, and requests without an Origin header bypass the comparison. https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions
- Advisory GHSA-mq59-m269-xvcx: `Origin: null` bypassed the Server Action CSRF check in `>=16.0.1`, fixed in 16.1.7. Our pin, 16.4.5, includes the fix. https://github.com/vercel/next.js/security/advisories/GHSA-mq59-m269-xvcx
- Route Handlers get **no** built-in CSRF protection. See next.js issue #101251 and discussion #101245 (Nov 2026).
- OWASP Next.js cheat sheet: treat each handler as an explicit HTTP boundary, and authorise close to the data, not in Proxy. https://cheatsheetseries.owasp.org/cheatsheets/Nextjs_Security_Cheat_Sheet.html
- Next.js Dec 2026 security release: Proxy is "not an authorization boundary". https://nextjs.org/blog/december-2026-security-release

## Options
1. Server Actions. These give a framework CSRF check, but they are harder to call from tests and the IDOR suite, and to version as an API contract.
2. **Route Handlers under `/portal-api/*` with a shared wrapper (`src/portal/api.ts`).** The wrapper requires all of the following:
   - an `Origin` header that exactly equals the configured `PORTAL_ORIGIN` (`null` and a missing Origin are refused);
   - `content-type: application/json` (a cross-site HTML form cannot send this);
   - a 16 KB body cap;
   - a strict schema;
   - a rate limit.

   Sessions are `SameSite=Lax`, httpOnly cookies.

## Decision
Option 2. Authorisation is never done in Proxy (there is no `proxy.ts`). Every handler resolves the actor, then reads data through RLS-scoped transactions.

## Consequences
- One explicit API surface that tests can call.
- The guard test sends requests with a foreign Origin, with `Origin: null`, without an Origin, and with a non-JSON content type.
