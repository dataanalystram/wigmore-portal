# Security review — enterprise hardening pass (branch `m11`, PR #2)

Method: differential review of the riskiest surfaces first (auth, session, tenant isolation, Payload admin, CSP, CI),
caller counts for blast radius, test coverage of each modified function, then a repo-grounded threat model
([`SECURITY.md`](SECURITY.md)) and an ASVS 5.0 L2 mapping ([`ASVS-L2.md`](ASVS-L2.md)). Every finding below has a
concrete exploit path, file:line evidence, the fix commit, the test that pins it and the residual risk. Passing CI is not
treated as proof of safety: each fix was read for what it does, not only for what its test asserts.

CI evidence: the final fully green run is **run 53061316207** on commit `03808ff` (see §4). Earlier runs are cited where
they found something.

## 1. Findings

| ID | Severity | Title | Fixed in |
|---|---|---|---|
| F10 | High | Four Payload collections fell back to "any signed-in Payload user" for create/update/delete | `27e9238` |
| F11 | High | Payload admin cookie honoured from any Origin (`csrf` empty); cookie not Strict, not Secure on https | `57ea4ac`, `d937c40` |
| F1 | High | Payload first-user registration let anyone become `experience_admin` on an empty users table | `036cecc` |
| F2 | Medium | Rate-limiter eviction: flooding new keys reset every bucket, including an active limit | `036cecc` |
| F3 | Medium | Session cookie without `__Host-` prefix (cookie tossing / fixation from a sibling host) | `036cecc` |
| F4 | Medium | Server logs could carry e-mail addresses, bearer tokens/JWTs and DB-echoed input | `036cecc` |
| F5 | Medium | Keycloak access token accepted without an audience or type check | `bb3c4bb` |
| F6 | Medium | Payload login / forgot-password had no per-client throttle (password spraying across accounts) | `bb3c4bb` |
| F7 | Low | Portal CSP allowed inline `<style>` elements (CSS injection / attribute-selector exfiltration) | `bb3c4bb` |
| F8 | Low | No statement or idle-in-transaction timeout on the app database pool | `4f945e6` |
| F9 | Low | Authentication events and pre-service refusals were not logged | `9bd04ab`, `88da955` |
| T1 | Test gap | authz-matrix had no foreign row to probe for 17 persona × endpoint pairs | `6627e21` |

### F10 — Payload collection access overwritten by a spread (High)
- **Exploit path.** `configCollection` built `access: { read: publishedOrStaff, create: isAdmin, update: isAdmin,
  delete: isAdmin, readVersions: isAdmin, ...c.access }` and then spread `...c`, whose own `access` replaced the merged
  object. Four collections pass a partial `access`: `personalization-rules` and `engagement-templates` and `packages`
  (`{ read: runtimeOrStaff }`) and `content-variants` (`{ create, update: isEditorOrAdmin }`). For the operations they
  did not name, Payload applies its default, which allows any signed-in Payload user. An `editor` (a non-admin Payload
  user) could therefore `POST/PATCH/DELETE /api/personalization-rules`, publish a rule that changes what every customer
  sees, rewrite engagement templates (message content), delete packages or content variants, and read rule version
  history. Anonymous callers were still refused, which is why the e2e-admin "non-admin" check (a portal persona with no
  Payload login) passed.
- **Evidence.** `src/collections/config.ts:34-44` (`configCollection`), collections at `config.ts:85,108,115,128`.
  Blast radius: every collection built by `configCollection` (7 of 8; `users` is separate).
- **Found by.** The new unit-security test `Payload collections: every registered collection has explicit
  read/create/update/delete access functions` failed in run `53055025623` (job `test`, unit 80 passed / 1 failed:
  `personalization-rules: access.create is an explicit function`).
- **Fix.** `...c` first, then the merged `access`.
- **Tests.** unit-security `Payload collections: every registered collection has explicit …` and `F10 Payload
  collection access: an editor cannot create, update or delete rules, templates, packages, objectives or question
  sets; may edit content variants only` (calls each collection's real access functions as an editor and as an admin).
- **Residual.** The test exercises the access functions Payload calls, not an editor over HTTP (no editor login exists
  in the e2e seed). Field-level access is covered for `roles`, `ruleVersion` and `fictional` only.

### F11 — Payload admin cookie and CSRF allowlist (High)
- **Exploit path.** Payload 3.90.2 `extractJWT` accepts its `payload-token` cookie from any `Origin` while
  `config.csrf` is empty, and its cookie defaults to non-Secure. The browser's SameSite=Lax default stops most cross-site
  POSTs, but a *same-site* page (any sibling subdomain of the portal's registrable domain, e.g. a compromised marketing
  host) can `fetch('/api/packages?where[id][exists]=true', {method: 'DELETE', credentials: 'include'})` with a signed-in
  admin's cookie attached, and Payload would act on it. Off https the cookie would also travel in clear.
- **Evidence.** `src/payload.config.ts:13-18` (`csrf`), `src/collections/config.ts:165-167` (`USERS_AUTH.cookies`).
- **Fix.** `csrf: [PORTAL_ORIGIN]`; admin cookie `SameSite=Strict`, `Secure` on https origins. With the allowlist set,
  Payload also refuses the cookie on a request that has neither `Origin` nor `Sec-Fetch-Site` (a non-browser replay).
- **Tests.** e2e-admin `Admin cookie: HttpOnly SameSite=Strict, and a cookie-authenticated request from a foreign
  Origin is not signed in` (logs the cookie flags, `/api/users/me` with a foreign Origin → `null`, bare replay → `null`,
  foreign-Origin `DELETE /api/packages` → 403); unit-security `Payload admin lockout …` asserts the cookie settings.
- **Residual.** SameSite=Strict means an admin following a link from e-mail to `/admin` signs in again. Secure is
  verified only by configuration (CI is http): **UNTESTED** on real TLS.

### F1 — Payload first-register (High)
- **Exploit path.** Payload serves `POST /api/users/first-register` (and the `/admin/create-first-user` form) while the
  `users` table is empty, and runs it with `overrideAccess`, bypassing `create: isAdmin` and the `roles` field access.
  On any deployment whose seed did not create the admin (`SEED_ADMIN_PASSWORD` unset: the CI test job, docker compose,
  README path B) the first anonymous visitor to `/admin` could create `{roles: ['experience_admin']}` and publish
  personalisation rules shown to every customer.
- **Evidence.** `src/collections/config.ts:142` (`refuseUnauthenticatedUserCreate`), registered at `config.ts:169`.
- **Fix.** `beforeOperation` refuses `create` unless the caller is a signed-in `experience_admin` or the seed (local API,
  `context.seedAdmin`), throwing Payload's `Forbidden`.
- **Tests.** unit-security `F1 payload users: no self-registration; first-register with an empty users table is refused
  too`; authz-matrix area `payload` (first-register over the wire).
- **Residual.** The seed path relies on `context.seedAdmin`, which only the local API can set. Blast radius: one hook on
  one collection; all user creation paths go through it (Payload operations).

### F2 — rate-limiter eviction (Medium)
- **Exploit path.** `hits.clear()` ran when the map passed 5000 keys. A client able to mint keys (many accounts, or many
  addresses behind a trusted proxy) could send 5000 throwaway keys and lift the limit on the bucket it was being limited
  in (e.g. dev sign-in, `/track`, any `/portal-api/*`).
- **Evidence.** `src/lib/publicRateLimit.ts:14` (`rateLimited`). Callers: `src/portal/api.ts:38` (every handler
  route), auth routes (`auth/dev`, `auth/keycloak`, `auth/callback`), `demo/website/track`, and now the Payload auth
  throttle (`config.ts:156`).
- **Fix.** Past the cap, least-recently-used buckets that are not at their limit are evicted first.
- **Test.** unit-security `F2 rate limiter: flooding new keys never resets a bucket that is being hit`.
- **Residual.** Per-instance memory only; several instances each keep their own counts. A global limit belongs at the
  edge/WAF: **Requires Mark / UNTESTED**.

### F3 — session cookie prefix (Medium)
- **Exploit path.** Without `__Host-`, a sibling subdomain or an active network attacker on plain http could set a
  `wp_session` cookie for the portal host (cookie tossing), fixing a victim into an attacker-chosen session.
- **Evidence.** `src/auth/session.ts:9` (`sessionCookieName`), options at `session.ts:26` (HttpOnly, SameSite=Lax, Secure
  on https, Path=/).
- **Fix.** `__Host-wp_session` whenever `PORTAL_ORIGIN` is https.
- **Tests.** unit-security `F3 session cookie: __Host- prefix on https origins only`; guard test `session cookie: sealed,
  tamper-evident, expires`.
- **Residual.** Local http keeps `wp_session` (browsers refuse `__Host-` without Secure). Real TLS: **UNTESTED /
  Requires Mark**.

### F4 — PII and secrets in logs (Medium)
- **Exploit path.** `scrubText` only removed `params:`. A Postgres error such as `invalid input syntax for type uuid:
  "<user input>"`, a library error containing an e-mail address, or an `Authorization: Bearer …` string reached stdout
  and any log pipeline with broader access than the database.
- **Evidence.** `src/lib/logRedact.ts:10`; used by Payload's logger (`src/payload.config.ts:26`) and the portal API
  error path (`src/portal/api.ts:53`).
- **Fix.** Redact e-mail addresses, bearer tokens, JWT/JWE strings and DB-echoed input.
- **Test.** unit-security `F4 logs: scrubText removes params, e-mail addresses, bearer tokens, JWTs and echoed DB input`.
- **Residual.** Pattern-based: a name typed in free text is not detectable. Log retention and access in a real pipeline:
  **Requires Mark**.

### F5 — Keycloak access-token audience and type (Medium)
- **Exploit path.** `identityFromTokens` verified the access token's signature, issuer and `azp`, but not `aud` or
  `typ`. Roles are read from the access token. A token from the same realm meant for another audience, or a token of
  another type signed by the same key, was acceptable as long as `azp` matched; ASVS 9.2.2/9.2.3/10.3.1 require both
  checks. The ID token's `azp` was not checked when it named several audiences (OIDC Core 3.1.3.7).
- **Evidence.** `src/auth/keycloak.ts:59-71`; callers `finishLogin` (`keycloak.ts:78`) and `refreshIfDue`
  (`keycloak.ts:91`), i.e. every Keycloak sign-in and every 5-minute refresh.
- **Fix.** Access token must carry `aud` ⊇ `KEYCLOAK_PORTAL_ACCESS_AUDIENCE` (default: the client id), `azp` = client id,
  `typ` = `Bearer`, and the same `sub` as the ID token; ID token `azp`, when present, must be the client id.
- **Tests.** contract tests, run against both the Keycloak adapter (local JWKS) and the fake IdP: `identity contract
  […]: access token without the portal audience, for another client (azp), not typ Bearer, or for another subject is
  refused` and `… an access token whose aud lists the portal among others is accepted`.
- **Residual.** Keycloak does not put the client id in the access token's `aud` by default: the realm needs an
  **audience mapper** on client `wigmore-portal` (**Requires Mark**). Without it sign-in fails closed (no session).

### F6 — Payload auth throttle (Medium)
- **Exploit path.** `maxLoginAttempts: 5` locks one account; it does not stop one client trying one common password
  against every admin/editor e-mail (spraying), nor flooding `forgot-password`. `/api` is outside the portal proxy, so no
  limiter applied.
- **Evidence.** `src/collections/config.ts:156` (`throttleAuthOperations`), lockout config `config.ts:165`.
- **Fix.** `beforeOperation` on `users` throttles `login`, `forgotPassword`, `resetPassword` and `unlock` to 20 per 10
  minutes per client key (429).
- **Tests.** unit-security `F6 Payload auth throttle …`, `Payload admin lockout: users auth locks an account for 15
  minutes after 5 failed logins`; e2e-admin `Admin lockout: 5 wrong passwords lock the account; the right password is
  then refused until the lock is cleared` (over the wire against the real Payload).
- **Residual.** Without `PORTAL_TRUSTED_PROXY=enabled` every anonymous direct client shares one bucket (fails closed),
  so an attacker can make admin login wait up to 10 minutes; lockout also lets anyone who knows an admin e-mail lock it
  for 15 minutes. Both are availability trade-offs accepted for a prototype; the real fix is an edge limit plus SSO for
  admins (**Requires Mark**).

### F7 — inline `<style>` elements (Low)
- **Exploit path.** `style-src 'self' 'unsafe-inline'` let any HTML injection add a `<style>` block; CSS attribute
  selectors (`input[value^="a"]{background:url(…)}`) can leak values. `img-src`/`connect-src 'self'` already limit the
  exfiltration channel, so severity is low.
- **Evidence.** `src/proxy.ts:21-23`.
- **Fix.** CSP Level 3 split: `style-src-elem 'self' 'nonce-<per request>'` (no `'unsafe-inline'`) and
  `style-src-attr 'unsafe-inline'`. `style-src 'self' 'unsafe-inline'` stays only as the fallback for browsers without
  `-elem`/`-attr` support, which CSP3 browsers ignore.
- **Tests.** headers-check: `style-src-elem without 'unsafe-inline', with the response nonce`, `style-src-attr
  'unsafe-inline' only`, `no inline <style> element without the nonce`; e2e console checks (no CSP violation) in
  Chromium (`e2e`, `e2e-m10`, `e2e-m11`), Firefox and WebKit (`e2e-xbrowser`); e2e `CSP: no securitypolicyviolation on
  public and signed-in pages when no screenshot is taken (style-src-elem nonce, F7)` (a `securitypolicyviolation`
  listener on 5 pages, all three browsers).
- **WebKit harness note.** Run `53057306430` (job `e2e-xbrowser (webkit)`) logged "Refused to apply a stylesheet …" 65
  times (legacy suite) and 16 times (M10 core). Cause: Playwright's screenshotter appends a `<style>` to the page in
  WebKit (`playwright-core/src/server/screenshotter.ts`, `inPagePrepareForScreenshots`); Chromium and Firefox inject it
  from an isolated world the page CSP does not cover. The policy refusing it is correct. The console check now counts
  that exact line separately **only** when it arrives inside a screenshot window (listed as
  `webkitScreenshotStyleRefusals` in the console result file); the same line at any other time still fails.
- **Why attributes stay inline.** ~100 React `style={{…}}` props, some computed per render (e.g. select widths in
  `internal/evidence/page.tsx:45-49`); nonces do not apply to attributes and hashes would need `'unsafe-hashes'` plus a
  hash per value. An attribute carries no selectors and cannot run code. Moving them to classes is a UI refactor left
  for a later milestone.
- **Residual.** Payload's `/admin` and `/api` keep their static policy with `'unsafe-inline'` (third-party admin bundle;
  G-CSP-ADMIN / DR-M11-5).

### F8 — database timeouts (Low)
- **Exploit path.** A slow query or a transaction left open by a crashed request could hold a pool connection and row
  locks indefinitely; ten such requests exhaust the `portal_app` pool (DoS).
- **Evidence / fix.** `src/db/pool.ts:12-14`: `statement_timeout` and `idle_in_transaction_session_timeout` 15 s,
  `connectionTimeoutMillis` 10 s.
- **Test.** DB test `pool: the portal_app pool bounds statements and idle transactions (15 s); a runaway query is
  cancelled` (runs as `portal_app`, `pg_sleep(16)` is cancelled).

### F9 — security event logging (Low)
- **Exploit path (detection gap).** Credential stuffing at the Keycloak callback, CSRF probes and schema fuzzing produced
  no log line, so nothing could alert on them.
- **Fix.** `src/lib/securityLog.ts`: one JSON line per event (no log injection), every string scrubbed, subject as a
  salted hash. `portal.refused` from `handler()` (`src/portal/api.ts:26`); `portal.auth` for Keycloak success/failure
  (reason class only), dev sign-in and sign-out (`auth/callback`, `auth/dev`, `auth/sign-out` routes). Refusals inside
  services keep going to `portal.audit_events`, which survive rollback (`src/portal/repo.ts`).
- **Test.** unit-security `Security log lines: one JSON line, no PII, no log injection, subjects hashed, failure reasons
  are classes only`.
- **Residual.** Shipping, retention, alerting and tamper protection of logs need a real pipeline (**Requires Mark**).

### T1 — authz-matrix coverage gap
Run `53052997788` (commit `036cecc`), job `test`: `Authz matrix: 622 passed, 17 failed (… idor 292/309 …)`. All 17 were
"no foreign <table> row in the seed to probe": an approver or multi-organisation customer can see every seeded
organisation holding outcomes/proposals, and notices belong to their recipient. The check was correctly a failure, not a
skip. Fix `6627e21`: the matrix creates a fictional organisation with no memberships (one row per id-addressed table,
copied from a seeded row with ids replaced), probes it for every persona × endpoint in addition to any seeded foreign
row, and removes it afterwards.

## 2. Other hardening in this pass (no exploit found)
- Keycloak start/callback rate limits; CORP, `X-Permitted-Cross-Domain-Policies: none`, wider Permissions-Policy (`036cecc`).
- Exact pins for `pg` 8.23.1, `server-only` 0.0.1, `tsx` 4.23.15 equal to the already-resolved lockfile versions;
  supply-chain-check now fails on any direct dependency that is a range or differs from the locked version (`bb3c4bb`, `4f945e6`).
- Every Payload collection has explicit read/create/update/delete functions and anonymous create/update/delete is
  false (unit-security `Payload collections: every registered collection has explicit read/create/update/delete access
  functions`). GraphQL is disabled (`src/payload.config.ts:23`).
- CI: full-tree `npm audit --audit-level=high` (dev included), CycloneDX SBOM artifact, project Semgrep rules, supply-chain
  gate (`036cecc`).

## 3. Confidence and coverage limits
- **High confidence** for tenant isolation (RLS + authz matrix + DB tests as `portal_app`), CSRF/transport on every
  mutating endpoint, Payload registration/lockout/collection access, token validation logic against a local JWKS.
- **Medium confidence** for rate limiting (per instance, single process in CI) and CSP (verified in Playwright Chromium,
  Firefox and WebKit, not real Safari or older browsers).
- **Not covered:** a real Keycloak realm (MFA, audience mapper, session policies), WAF/edge limits, TLS and HSTS on a real
  domain, KMS / secret manager for `PAYLOAD_SECRET` and DB credentials, a real reverse proxy and `PORTAL_TRUSTED_PROXY`,
  real Safari, log pipeline, backups, and a penetration test: **UNTESTED / Requires Mark**.
- **Server-side session revocation: not implemented (Partial, ASVS 7.4.1).** Sign-out clears the cookie, but a copied
  sealed session token stays valid until its 8 h limit; for Keycloak sessions only until a 5-minute refresh is refused,
  and portal sign-out does not end the Keycloak session (no end-session or token-revocation call). A fix needs a
  portal migration (a per-principal session version), a change to the `SECURITY DEFINER` `portal.resolve_principal`, a
  check in both session readers (`src/auth/actor.ts`, `src/portal/api.ts`) and an e2e cookie-replay test; that is more
  than a small change this late in the pass, so it is left documented.
- Review scope was the repository at `03808ff`; third-party code (Next.js, Payload, React) was trusted at its pinned
  versions, with `npm audit` as the only check. Remaining advisories: 5 moderate (GHSA-67mh-4wv8-2f99, esbuild ≤ 0.24.2
  dev server answers cross-origin requests), reached through `@payloadcms/db-postgres` → `drizzle-kit` →
  `@esbuild-kit/*` → `esbuild`, so they sit in the production dependency tree; npm reports "No fix available". The
  portal never starts an esbuild dev server, so the vulnerable code path is not exercised. Audit gates: production
  high 0 / critical 0 and full tree `--audit-level=high` pass.

## 4. Final CI evidence
**Run 53061316207 on `03808ff` (event `pull_request`): all nine jobs succeeded.** Counts are from the job logs
(GitHub Actions API). The docs-only commit that fills these placeholders triggers its own run, cited in the PR.

| Job | Id | Result |
|---|---|---|
| test | 164306751388 | typecheck ok; unit 82/82 (incl. unit-security); contract 31/31; guard 5/5; migrations 2 Payload + 7 portal, `portal_app` non-privileged, RLS forced on all portal tables; DB as `portal_app` 45/45 (db 27, db-m10 8, db-m11 10); client bundle 89 files clean; headers-check 219 passed / 0 failed; production `/auth/dev` json 404 / form 404, persona markup 0; **authz matrix 983 passed / 0 failed** (session 18/18, csrf 78/78, authn 17/17, input 54/54, idor 653/653, role 26/26, payload 29/29, pages 108/108); e2e Chromium 36/36 (axe 68 pages, id/test-id 68); e2e-m10 Chromium full 14/14; e2e-m11 Chromium 16/16; e2e-faults 3/3 |
| e2e-admin | 164306751823 | Payload admin, Chromium, 18/18 (F11 cookie flags and foreign-Origin refusal, lockout) |
| e2e-xbrowser (firefox) | 164306751818 | legacy e2e 36/36 (axe 68) incl. the F7 CSP test; console 0 error lines; e2e-m10 core 9/9 |
| e2e-xbrowser (webkit) | 164306751903 | legacy e2e 36/36 (axe 68) incl. the F7 CSP test, **1 PARTIAL** (Runner reload as goto, upstream WebKit crash); console: 65 Playwright screenshot-injected `<style>` refusals counted separately, 2 expected 4xx, **0 other**; e2e-m10 core 9/9 (16 screenshot-injected refusals) |
| dependencies | 164306751827 | npm audit production: critical 0, high 0, moderate 5 (accepted); full tree `--audit-level=high` pass; supply-chain-check 139 passed / 0 failed; SBOM CycloneDX 1.5, 478 components (artifact) |
| static-analysis | 164306751843 | Semgrep: 151 rules, 178 files, 0 findings |
| secrets-scan | 164306751732 | gitleaks 8.30.1: no leaks found |
| migration-snapshot | 164306751734 | Payload schema snapshot current |
| compose-smoke | 164306751700 | image build, app and db healthy, migrations 7/7 + seed in the container, route checks, torn down |

The code-bearing commit before it, `d328d17`, was green in run 53059477617 with the same counts.
