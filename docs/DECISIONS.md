# Architectural decisions (ADRs)

Each ADR: context → decision → consequence. Status: Proposal unless noted.

## ADR-001 Same stack and versions as the website (Confirmed by code)
Next 16.4.5, Payload 3.90.2, React 19.2.6, TypeScript 5.7.3 strict, Postgres 17, jose 6.2.15, Node 22, npm with lockfile (seeded from the site's `package-lock.json` so transitive resolutions match). No upgrades (prompt §4).

## ADR-002 Token CSS, no Tailwind (deviation from prompt §7, justified)
The prompt prefers "Tailwind aligned with existing conventions", but the existing site has **no Tailwind**: all look-and-feel is one token file. Adding Tailwind would create a second styling convention. The portal copies the site tokens verbatim into `src/app/(portal)/tokens.css` and adds portal tokens (`--surface-*`, `--ok/--warn/--risk`, `--dur-quick/--dur-base`, `--ease-out`). Revisit if the website adopts Tailwind.

## ADR-003 Native accessible elements; no Radix for now
Controls used: radio/checkbox fieldsets, `<details>`, links-as-tabs (`aria-current`), `role=status` toasts. None needs a focus-trapped dialog or popover. Add `@radix-ui/react-dialog` only when a modal is required.

## ADR-004 One motion system: CSS transitions + View Transitions API
Durations from tokens, `prefers-reduced-motion: reduce` sets all to 0 and disables view transitions. No Motion, GSAP or Lenis: no interaction in scope needs physics or scroll-driven timelines.

## ADR-005 (superseded by docs/adr/0001) zod 3.25.76 for API boundaries
Already in the site's tree (transitive via plugin-mcp) at 3.25.76; pinned exactly as a direct dependency. All `/portal-api/*` bodies are parsed with `.strict()` schemas (mass-assignment protection). Payload field validation covers admin input.

## ADR-006 Data ownership: Payload config + `portal` schema with RLS
Payload owns configuration/content (schema `public`, Payload migrations). Tenant transactional data lives in schema `portal`, created by hand-reviewed SQL migrations (`db/portal/*.sql`), with RLS `FORCE`d on every tenant table and accessed only through the login role `portal_app` (no superuser, no BYPASSRLS, no DDL). Each request runs in a transaction that sets `portal.org_ids`, `portal.journey_ids`, `portal.principal_id` with `set_config(..., true)` (transaction-local, safe with poolers in transaction mode). Rejected alternative: Payload collections with access functions only: protects Payload APIs but not raw SQL, which Mark asked for ("Keycloak must protect every row and every table").

## ADR-007 Deterministic engine behind Axiom ports
`src/engine/*` is pure TypeScript (no I/O): discovery, decision, recommend, commercial, outcomes. `src/integration/ports.ts` defines Axiom-compatible interfaces; local adapters are the only implementations. Every recommendation carries `source: 'seeded-deterministic'`. No LLM.

## ADR-008 Auth boundary: Keycloak-compatible, dev personas gated at build time
`src/auth/keycloak.ts` mirrors the site's Wigmore ID flow (code+PKCE S256, sealed flow cookie, JWKS/iss/aud/nonce, A256GCM session, 5-min refresh) for client `wigmore-portal`, realm roles `portal-<role>`. Off unless configured. Dev persona sign-in is compiled in only when `PORTAL_DEV_PERSONAS=enabled` at **build** time (inlined via `next.config.mjs env`), and `next.config.mjs` throws when that flag meets `PORTAL_ENV=production` (or `VERCEL_ENV=production`). Roles from the identity; organisation access only from memberships in the portal schema.

## ADR-009 Engagements: one model, channel adapters
`engagements` rows with `channel` portal | internal | email, `status` delivered | suppressed | previewed, `dedupe_key` UNIQUE. The email adapter renders and stores a preview; nothing is sent. Purposes: transactional (always), service (needs preference), marketing (needs explicit consent; none seeded).

## ADR-010 Migrations verified
Payload migrations via `payload migrate`; portal SQL via `scripts/portal-migrate.ts` with ledger `portal.schema_migrations` and checksum. `ci/migrate-verified.sh` checks both ledgers against the code, like the site.
