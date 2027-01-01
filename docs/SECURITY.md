# Wigmore Portal — threat model (STRIDE per trust boundary)

Scope: this repository at branch `m11`, updated for `m12` (prototype). All data is fictional. Method: a repo-grounded threat model
(trust boundaries, assets, abuse paths, evidence anchors), reviewed with a differential review of the security pass
commits. Companion documents: [`ASVS-L2.md`](ASVS-L2.md) (control status and evidence) and
[`SECURITY-REVIEW.md`](SECURITY-REVIEW.md) (findings F1–F16, H1 and R1 with exploit paths and fixes; F12 onwards in §5 there).

Evidence rule: a control is claimed only with a test name and a CI run id. Anything that needs real infrastructure is
marked **UNTESTED** or **Requires Mark** (a decision or environment owned outside this repo), never claimed. That covers:
Keycloak MFA and the real realm/client, WAF, TLS termination, KMS / secret management, a real reverse proxy, real
Safari, and a penetration test.

## 1. System and assets

| Component | Code | Notes |
|---|---|---|
| Portal pages and API (Next.js 16, Node runtime) | `src/app/(portal)/**`, `src/portal/api.ts`, `src/proxy.ts` | Per-request nonce CSP; every mutating API goes through `handler()` |
| Identity | `src/auth/keycloak.ts`, `src/auth/session.ts`, `src/auth/devPersonas.ts` | Keycloak OIDC (auth code + PKCE); dev personas are a build-time-off local switch |
| Data | `db/portal/*.sql`, `src/db/withActor.ts`, `src/portal/repo.ts` | Postgres, forced RLS, app role `portal_app` |
| Payload CMS admin and REST | `src/app/(payload)/**`, `src/collections/config.ts`, `src/access/payloadAccess.ts` | Separate identity (Payload users), experience configuration |
| Website `/track` contract | `src/app/(portal)/portal-api/track/route.ts`, `src/app/(portal)/demo/website/track/route.ts` | Consent-gated behavioural events |
| Adapters | `src/integration/ports.ts`, `src/integration/local.ts` | Keycloak, Axiom decisioning, Neo4j, LangGraph behind ports; local fakes only |
| CI / supply chain | `.github/workflows/ci.yml`, `scripts/security/*`, `.semgrep/portal-security.yml` | Public repo |

Assets: organisation-scoped journeys, answers, proposals and approvals (confidentiality and integrity across tenants);
the approval record (non-repudiation); session cookies and Keycloak refresh tokens (in the sealed session); Payload
experience configuration (rules decide what customers see); audit events; the CI pipeline and the dependency tree.

Attackers considered: an anonymous internet client; a signed-in user of one organisation trying to reach another
(cross-tenant IDOR); a signed-in user trying to exceed their role; an editor in Payload trying to become admin; a
malicious third-party site (CSRF, clickjacking, CSS/script injection); a malicious or typo-squatted package; a pull
request author against CI.

## 2. Boundary A — browser → Next.js (portal pages and `/portal-api/*`)

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| S | Forged or replayed session | Session is an A256GCM-sealed JWT (`src/auth/session.ts:19`), HttpOnly, SameSite=Lax, Secure + `__Host-` prefix on https (`session.ts:9,26`, F3). Guard test `session cookie: sealed, tamper-evident, expires`; unit-security `F3 session cookie`. | Done |
| S | Copied cookie replayed after sign-out (M12, R1) | The cookie names a server-side session (`portal.sessions`, `db/portal/008`); every request resolves the principal through that live row (`src/auth/actor.ts:20`), and sign-out / **Sign out everywhere** revoke it (`auth/sign-out/route.ts`). `portal_app` has no grant on the table. db-m12 `sessions: …` ×4; e2e-m12 `Sessions: a copied session cookie … is refused (page and API 401) after sign-out` and `"Sign out everywhere" …`. Keycloak SSO session not ended by portal sign-out: **Requires Mark**. | Done (portal) |
| S | Dev persona switcher reachable in production | Inlined build flag; `next.config` refuses personas in production (guard tests `next.config refuses dev personas with PORTAL_ENV=production` …); CI step "Production build serves no persona sign-in" + client bundle scan. | Done |
| S | Token substitution at the Keycloak callback (another client's token, an ID token used as access token) | `identityFromTokens` checks ID token iss/aud/nonce/exp/azp and access token iss/aud/azp/typ=Bearer/sub (`src/auth/keycloak.ts:59-71`, F5). Contract tests `identity contract [Keycloak adapter (local JWKS)] …` and the same contract against the fake IdP. Real realm and audience mapper: **Requires Mark**. MFA: **UNTESTED / Requires Mark**. | Done (local) |
| T | CSRF on a mutating endpoint | `handler()` refuses a missing, foreign or `null` Origin with 403 (`src/portal/api.ts:16-19,36`); JSON content type required (415). authz-matrix area A covers every mutating endpoint. | Done |
| T | Mass assignment | Strict schemas (`src/lib/validate.ts`), unknown field → 422, own properties only since M12 F15 (`Object.hasOwn`); authz-matrix area A; unit-m12 `F15 …`. | Done |
| T | Workflow races and out-of-order steps (M12 F12, F13, F14, F16) | Journey row lock + editable-stage guard on completing discovery; outcome review bound to the version reviewed (409 when stale); one live proposal per journey (`proposals_one_live`); one interaction per person, kind and decision (`journey_events_interaction_once`). db-m12 `F12`–`F16`; SECURITY-REVIEW §5. | Done |
| R | A refused request leaves no trace | `refused()` writes one PII-free JSON line per refusal before a service is reached (`api.ts:26`); refusals inside a service go to `portal.audit_events`, kept after rollback (`src/portal/repo.ts`, DB test `idor: … sanitised audit row`). | Done |
| I | Cross-tenant read through an id (IDOR) | RLS + services return the same 404 for foreign, random and malformed ids; authz-matrix area B checks body equality and that the foreign row is unchanged. | Done |
| I | Clickjacking, script injection, CSS exfiltration | Nonce CSP with `strict-dynamic`, no script `unsafe-inline`; `style-src-elem 'self' 'nonce-…'` refuses an injected `<style>` (F7); `frame-ancestors 'none'`, `object-src 'none'`, COOP, CORP, nosniff, Permissions-Policy (`src/proxy.ts`, `next.config.mjs`). headers-check in CI; e2e console checks (no CSP violation) in Chromium, Firefox and WebKit. Inline style **attributes** remain allowed (see F7 residual). | Done / Partial |
| D | Request flooding | Per-route limiter keyed on principal or salted client hash (`src/lib/publicRateLimit.ts:14,40`, F2 eviction fix); body cap 413. Per-instance only; a global limit (WAF/edge) is **Requires Mark / UNTESTED**. | Partial |
| E | A role reaching another role's page or action | Server-side role gates; authz-matrix areas C and D (pages × 9 personas). | Done |

## 3. Boundary B — Next.js → Postgres

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| S | App connects with a privileged role | `portal_app` is LOGIN, NOSUPERUSER, NOBYPASSRLS, no DDL (`db/portal/001_init.sql:2-3`); DB test `rls: portal_app is not superuser and cannot bypass RLS`. Tests run as `portal_app`. | Done |
| T | Writing into another organisation | RLS `WITH CHECK`; DB test `rls: inserting a row for another organisation is rejected (WITH CHECK)`. Approval integrity enforced by triggers: `approval: database triggers refuse self-approval and status forgery even with direct SQL`. | Done |
| S/E | App role reads or forges sessions (M12) | `portal.sessions`: RLS enabled + forced, policy passes only the table owner, `REVOKE ALL … FROM portal_app`; reached only through `open_session`, `revoke_session`, `resolve_principal(subject, session)` (SECURITY DEFINER, keyed by subject and session id). db-m12 `sessions: portal_app has no direct access …` (42501 ×4). Residual: `portal_app` can call `open_session` for any subject (same trust as the session key). | Done |
| T | SQL injection | Bind parameters only (`src/db/withActor.ts:16-19`); Semgrep rule `portal-sql-string-interpolation`. | Done |
| R | History rewritten | Append-only tables: `rls: append-only tables cannot be updated or deleted by the app role`. | Done |
| I | Scope leaks between requests through pooled connections | Scope set with `set_config(…, true)` (transaction-local) inside one transaction (`withActor.ts:10-21`); `rls: with no scope set, every tenant table returns zero rows`. | Done |
| D | Long-running queries | Not bounded by a statement timeout in this prototype. | Gap (residual) |
| E | RLS forgotten on a new table | `001_init.sql:292` forces RLS on every tenant table in a loop; migration-snapshot job verifies the schema. | Done |
| — | DB credentials, TLS to Postgres | Per-run throwaway secrets in CI; compose requires secrets (`${VAR:?}`). TLS to the database and KMS-held credentials: **UNTESTED / Requires Mark**. | Requires Mark |

## 4. Boundary C — Payload admin and REST (`/admin`, `/api`)

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| S | Self-registration of the first admin on an empty users table | `refuseUnauthenticatedUserCreate` (`src/collections/config.ts:142`, F1); unit-security `F1 payload users`. | Done |
| S | Password guessing against one account | `maxLoginAttempts: 5`, `lockTime: 15 min` (`config.ts:165`); unit-security `Payload admin lockout …`; e2e-admin `Admin lockout: 5 wrong passwords lock the account …` over the wire. | Done |
| S | Password spraying across accounts, forgot-password flooding | Per-client throttle on login/forgotPassword/resetPassword/unlock, 20 per 10 min (`config.ts:156`, F6); unit-security `F6 Payload auth throttle`. | Done (per instance) |
| T | CSRF with the admin cookie from a sibling host | `csrf: [PORTAL_ORIGIN]`, cookie SameSite=Strict, Secure on https (`src/payload.config.ts:13-18`, F11); e2e-admin `Admin cookie: HttpOnly SameSite=Strict, and a cookie-authenticated request from a foreign Origin is not signed in`. | Done |
| T | Editor escalates to admin | `roles` field access `adminField`; users create/update/delete `isAdmin`; e2e-admin `Non-admin personas are refused …`. | Done |
| T | Collection without access control (Payload default = any logged-in user) | F10: a spread order bug had dropped create/update/delete on 4 collections (editor could change rules). Fixed in `configCollection` (`src/collections/config.ts:34-44`); unit-security `Payload collections: every registered collection has explicit …` and `F10 Payload collection access: an editor cannot …`. | Done |
| I | Static admin CSP keeps `unsafe-inline` | Third-party admin bundle; narrow exception for `/admin` and `/api` only (`next.config.mjs`), DR-M11-5 / G-CSP-ADMIN. | Accepted residual |
| R | Config change without a record | Payload versions/drafts on configuration collections; `ruleVersion` increments on publish (DB test `rule versioning …`). | Done |
| D | Lockout used to deny an admin | A locked admin waits 15 minutes; with no trusted proxy all direct anonymous traffic shares one throttle bucket (fails closed). | Accepted residual |

## 5. Boundary D — website `/track` contract

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| S/T | Cross-site event injection | Origin must equal the portal origin (`demo/website/track/route.ts:16`, `handler()` for `/portal-api/track`). | Done |
| I | Tracking without consent | Collected only with current performance consent; without it 204, nothing stored, id cookie deleted (`demo/website/track/route.ts:20-24`); e2e-m11 withdrawal test waits for the 204. | Done |
| D | Event flood | 120 / 10 min per client, 2 KB body cap (`track/route.ts:8,25-27`). | Done (per instance) |
| I | Arbitrary asset keys stored | Event enum + `TRACK_TOKEN` pattern; never writes the database in the demo. | Done |

## 6. Boundary E — adapters (Keycloak, Axiom, Neo4j, LangGraph)

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| S | IdP response forged | JWKS signature + claims checks (F5); contract tests for adapter and fake. Real Keycloak: **Requires Mark**. | Done (local) |
| T | Adapter returns data outside the actor's scope | Identity never carries organisation access (`identity contract … never carries organisation access`); org scope comes from portal memberships under RLS. | Done |
| R | Duplicate workflow side effects | Idempotency key contract (`workflow contract … idempotency`, DB test `workflow: a repeated execution …`). | Done |
| D | IdP down | Refresh fails closed (`refreshIfDue` returns null → signed out). | Done |
| — | Real Axiom / Neo4j / LangGraph endpoints, their TLS and credentials | Only local fakes exist. | UNTESTED / Requires Mark |

## 7. Boundary F — CI and supply chain (public repository)

| STRIDE | Threat | Control (evidence) | Status |
|---|---|---|---|
| T | Malicious PR runs with secrets | No `pull_request_target`; top-level `permissions: contents: read`, no write; checkout without persisted token; no `github.event.*` in `run:` (supply-chain-check §4). | Done |
| T | Mutable Action tags | Every `uses:` pinned to a 40-hex SHA (supply-chain-check). | Done |
| T | Slopsquatting / typo packages, lockfile tampering | Registry existence + age check, sha512 integrity, registry-only resolution, exact pins equal to the locked version (supply-chain-check §1–3). | Done |
| I | Secrets in the repo | gitleaks job; no secrets in compose, `.env.example`, Dockerfile. | Done |
| E | Known-vulnerable dependency | `npm audit` production high = 0 (audit-check) and full tree `--audit-level=high` incl. dev; CycloneDX SBOM artifact; Semgrep (p/typescript, p/nextjs, p/owasp-top-ten, p/nodejs, p/secrets + project rules). | Done |

## 8. Out of scope / not verifiable here

Keycloak MFA and realm hardening, WAF and global rate limiting, TLS termination and HSTS preload on a real domain, KMS
or a secret manager for `PAYLOAD_SECRET`/database credentials, a real reverse proxy (`PORTAL_TRUSTED_PROXY`), real
Safari (only Playwright WebKit), production logging pipeline and retention, backups, and a penetration test:
**UNTESTED / Requires Mark**.

## 9. M12: Decepticon-method review and the Decepticon workflow

The M12 red-team review applied the Decepticon playbooks by hand (findings F12–F16, H1 and the session residual R1 in
[`SECURITY-REVIEW.md`](SECURITY-REVIEW.md) §5, each proven by a test that failed in CI run `53079817734` before its fix).

`.github/workflows/decepticon.yml` runs the Decepticon tool itself (source-only, full scope, fail on high) on manual
dispatch. Status: **not yet run: needs a repo secret from Ram; upstream removed the action after 8d4f4f6.** The workflow
pins that last commit (`8d4f4f66f5ce27efc48aee33e337d43bd633db4c`) and the 1.5.2 CLI, asks only for `contents: read`, and
keeps its SARIF as an artifact (no `security-events: write`). It is **never counted as a pass**: without the secret its
first step fails with "Decepticon scan not run", and no CI gate or status in these documents depends on it. Running it
spends model-provider credit (Ram's decision).
