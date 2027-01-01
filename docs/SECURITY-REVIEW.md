# Security review — enterprise hardening pass (branch `m11`, PR #2) and M12 red-team review (branch `m12`, PR #3, §5)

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
- **Server-side session revocation: not implemented at M11 (Partial, ASVS 7.4.1); implemented in M12, see §5 R1.** Sign-out clears the cookie, but a copied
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

## 5. M12: Decepticon-method red-team review (branch `m12`, PR #3)

**Method.** The Decepticon playbooks (BitterSecurity/Decepticon, Apache-2.0; copies of the detector, verifier
"seven-question gate", severity calibration, counterevidence, fix verification, and the web exploit playbooks for IDOR,
race conditions, business logic, mass assignment, prototype pollution, open redirect, SSRF, SQLi, SSTI, XSS and
deserialisation) were applied **by hand** to the repository at `62af50a`. The Decepticon tool itself has **not run**
(`decepticon.yml`, §5.3). Each candidate was confirmed only by a test that failed on the unfixed code in CI, and each fix
was checked against the same test going green ("fix verification"). Severity follows the calibration playbook: an
authenticated actor acting inside their own organisation, integrity of the workflow, no cross-tenant read or write.

**Red proof.** Run `53079817734` on `5d7e117` (the tests and the CI step only, no fix), job `test` (164366741096), step
"M12 tests": unit-m12 7 tests, 5 pass, **2 fail** (F15, H1); db-m12 7 tests, 0 pass, **7 fail** (F12 ×2, F13, F14 ×2,
F16 ×2). The earlier suites in that job were green (unit 82/82, contract 31/31, guard 5/5, db 27/27, db-m10 8/8,
db-m11 10/10), so the failures are the findings, not a broken fixture. Observed values are quoted per finding.

| ID | Severity | Title | Confirmed | Fixed in |
|---|---|---|---|---|
| F12 | Medium | `completeDiscovery` had no stage guard: a journey in approve / deliver / measure could be pulled back to recommend | Yes (red: 409 expected, 200 got, twice) | `88cabf2` |
| F13 | Medium | Outcome verify / return was not bound to the version the reviewer saw | Yes (red: stale verify 200) | `88cabf2` |
| F14 | Medium | Two live proposals per journey through a race in "prepare draft" | Yes (red: 4 concurrent requests → 4 live proposals) | `88cabf2`, fixtures `bfdba27` |
| F15 | Low | Strict validator used `k in shape`: inherited names (`constructor`, `__proto__` …) passed the unknown-field check | Yes (red: `constructor` accepted) | `88cabf2` |
| F16 | Low | Engagement interaction dedupe was check-then-insert and raced | Yes (red: 8 concurrent → 2 events) | `88cabf2` |
| H1 | Low (hardening) | `content-variants.href` had no validator (any URL, set by an editor) | Yes (red: no validator) | `88cabf2` |
| R1 | Medium (M11 residual) | No server-side session revocation (ASVS 7.4.1 Partial in M11) | Documented in §3 at M11 | `88cabf2` |

### F12 — discovery completion without a stage guard (Medium)
- **Exploit path.** A customer (or delegated consultant) of the organisation POSTs
  `/portal-api/journeys/:id/complete` on a journey whose proposal is in commercial review (stage `approve`) or in
  delivery. `completeDiscovery` never looked at the stage: it set the stage to `recommend`, wrote a new recommendation
  and roadmap and re-routed a discovery review. With the journey back in `recommend`, `submitAnswer` accepts answer
  changes again (`EDITABLE_STAGES`), so the scope the approver is reviewing no longer matches the discovery answers, and a
  delivered journey shows as not started. A second path is a race: completion reads `validate` while a proposal
  submission moves the journey to `approve`, then overwrites `approve` with `recommend` after the submission commits.
- **Evidence.** `src/portal/services.ts:178-192` at `62af50a` (`repo.getJourney`, then `repo.setStage(…'recommend')`);
  route `src/app/(portal)/portal-api/journeys/[id]/complete/route.ts`.
- **Red.** db-m12 `F12 completeDiscovery: a journey past the editable stages …` expected 409, got 200; `F12 … the
  journey row is locked …` (an owner transaction holds the row and moves it to `approve`) expected 409, got 200.
- **Fix.** `repo.lockJourney` (`src/portal/repo.ts:62`, `SELECT … FOR UPDATE OF j` under RLS) and the editable-stage
  guard with an audited 409 (`services.ts:188-190`).
- **Tests.** db-m12 `F12 …` ×2 (both green after the fix).
- **Residual.** `validate` stays an editable stage by design (answers can be corrected while a draft proposal exists), so
  completing discovery from `validate` still returns the journey to `recommend` with its draft in place (M9 behaviour).

### F13 — outcome review not bound to the reviewed version (Medium)
- **Exploit path.** The reviewer opens result v1 (pending verification). Meanwhile the customer records v2, submits its
  evidence and requests verification (each step allowed from any state by `outcomeTransition('record')`). The reviewer's
  "Verify this result" for v1 then verifies **v2**, a figure they never saw; the database trigger only checks that the
  review is for the *current* version, which v2 now is.
- **Evidence.** `src/portal/services.ts:400-419` at `62af50a` (no version in the input; `o.current_version` used).
- **Red.** db-m12 `F13 outcome verification: a verify (or return) for a version that is no longer current …`: expected
  409, got 200.
- **Fix.** `verify` and `return` require `version` (422 without it) and answer 409 when it is not the current version,
  with an audited denial (`services.ts:416-421`); the route schema takes `version`
  (`src/app/(portal)/portal-api/outcomes/[id]/verification/route.ts`); the review controls send the version they render
  (`src/components/OutcomeVerification.tsx`, `data-version`). db-m11 callers now pass the version they review.
- **Tests.** db-m12 `F13 …` (stale verify 409, stale return 409, missing version 422, no review row, then the current
  version verifies); e2e-m12 `Outcome review over HTTP: a verify without its version is refused (422) and a stale
  version is refused (409)`.
- **Residual.** The reviewer still sees no diff between versions; a reload shows the newer one.

### F14 — two live proposals per journey (Medium)
- **Exploit path.** `createDraftProposal` read "is there a live proposal?" and then inserted, with nothing in between to
  serialise two requests. Two "Prepare draft" clicks (or a script) in flight on one journey created two live proposals;
  `proposalFor` shows only the newest, so the other one could be submitted, approved and accepted out of sight.
- **Evidence.** `src/portal/services.ts:213-236` at `62af50a`; `db/portal/001_init.sql` has no constraint on live
  proposals per journey.
- **Red.** db-m12 `F14 … partial unique index, even with direct SQL`: expected `23505`, got `ok`; `F14 … two concurrent
  "prepare draft" requests …`: 4 parallel requests left **4** live proposals (expected 1).
- **Fix.** `proposals_one_live`, a partial unique index on `proposals(journey_id) WHERE status NOT IN ('rejected',
  'withdrawn')` (`db/portal/008_sessions_and_integrity.sql:76`); the journey row lock in `createDraftProposal`
  (`services.ts:225`); a unique violation maps to 409 in the service (`services.ts:246`) and, for any route, in
  `handler()` (`src/portal/api.ts:55`). Two db-test fixtures that had put a second live proposal on a seeded journey now
  get a journey each (`bfdba27`).
- **Tests.** db-m12 `F14 …` ×2 (after the fix: `[200, 409, 409, 409]`, one live proposal).
- **Residual.** The index lists the terminal statuses; a new terminal status needs the index changed with it. A database
  that already holds two live proposals for one journey makes migration 008 fail loudly (none exists: no deployment).

### F15 — strict validator accepted inherited property names (Low)
- **Exploit path.** `v.object` refused unknown keys with `!(k in shape)`. `in` also finds inherited names, so a body such
  as `{"action":"submit","constructor":{"isAdmin":true}}` passed the mass-assignment guard; the key was then dropped, not
  used, which is why this is Low: it defeats the guard's promise (refuse, don't drop) and would become a mass-assignment
  or prototype path the day a shape is looked up dynamically.
- **Evidence.** `src/lib/validate.ts:50` (and `:53` for `required`) at `62af50a`.
- **Red.** unit-m12 `F15 strict objects: an inherited property name … is an unexpected field`: `constructor: accepted by
  the strict object`.
- **Fix.** `Object.hasOwn(shape, k)` and `Object.hasOwn(o, k)` (`src/lib/validate.ts:52,55`).
- **Tests.** unit-m12 `F15 strict objects …` (constructor, toString, hasOwnProperty, valueOf, isPrototypeOf, `__proto__`)
  and `F15 records and parsing never touch Object.prototype`.
- **Residual.** None known; `v.record` already used `Object.fromEntries`, which defines own properties.

### F16 — engagement interaction dedupe raced (Low)
- **Exploit path.** `recordInteraction` checked for an earlier `engagement_<kind>` event for (person, decision) and then
  inserted. Parallel POSTs to `/portal-api/engagements` all passed the check, inflating the evidence chain's click,
  dismissal and completion counts (`/internal/evidence`), which feed the engagement-to-outcome report.
- **Evidence.** `src/portal/engagement.ts:63-64` at `62af50a`.
- **Red.** db-m12 `F16 … even with direct SQL`: expected `23505`, got `ok`; `F16 … concurrent identical interactions …`:
  8 parallel requests wrote **2** events (expected 1).
- **Fix.** `journey_events_interaction_once`, a unique index on `(actor, event, data->>'correlationId')` for the three
  interaction events (`db/portal/008_sessions_and_integrity.sql:79`), and `INSERT … ON CONFLICT DO NOTHING` with
  `recorded` taken from the row count (`src/portal/engagement.ts:65`).
- **Tests.** db-m12 `F16 …` ×2 (after the fix: 1 event, exactly one `recorded: true`).
- **Residual.** Notice dismissals (`engagementId`, no correlation id) are outside the index; they are already single-shot
  (`UPDATE … WHERE status = 'delivered'`).

### H1 — content-variant link without a validator (Low, hardening)
- **Exploit path.** A Payload `editor` (who may edit content variants, F10) could set `href` to an external or
  `javascript:` URL on content the portal returns to customers. It is not rendered as a link in the portal today, so no
  customer could click it: hardening, not an exploitable issue.
- **Evidence.** `src/collections/config.ts:133` at `62af50a`.
- **Red.** unit-m12 `H1 content variants: href accepts a portal path only`: `content-variants.href has a validator`
  (got `undefined`).
- **Fix.** `validators.path`, a portal path that starts with a single `/` (`src/collections/config.ts:28,32,136`).
- **Tests.** unit-m12 `H1 …` (javascript:, https://, `//host`, data:, `/\host` refused; portal paths and empty accepted).

### R1 — server-side session revocation (the M11 residual, ASVS 7.4.1)
- **Before.** Sign-out only cleared the cookie; a copied sealed token stayed valid for up to 8 h (§3).
- **Fix.** Migration 008 (`db/portal/008_sessions_and_integrity.sql:9-73`): `portal.sessions` with forced RLS, a policy
  only the table owner passes and **no grant** to `portal_app`; `open_session(subject, ttl)`, `revoke_session(subject,
  session, everywhere)` and a 2-argument `resolve_principal(subject, session)` that returns the principal only through a
  live, unexpired, unrevoked session; the 1-argument resolver is dropped. The sealed cookie carries the session id
  (`src/auth/session.ts:13,32`; a cookie without one is refused); `getActor` resolves through it (`src/auth/actor.ts:20`),
  so `handler()` answers 401 for a revoked session. Sign-in (`auth/dev`, `auth/callback`) opens a session and fails closed
  (503, no cookie) when the store is down; sign-out revokes it, `{"everywhere": true}` revokes every live session of the
  person (`auth/sign-out/route.ts`); the account page has **Sign out everywhere** (`data-testid="sign-out-everywhere"`).
- **Tests.** db-m12 `sessions: …` ×4 (no direct access for `portal_app` (42501 on select/insert/update/delete), revoke one,
  everywhere, wrong subject revokes nothing, expired refused, lifetime bounds); db-test `rls: the identity resolver …
  only through that principal's live session` (1-argument resolver gone: 42883); guard `session cookie: …` (no `sid`,
  no session); e2e-m12 `Sessions: a copied session cookie … is refused (page and API 401) after sign-out`, `Sessions:
  "Sign out everywhere" …`, `Sessions: a forged sign-out from another origin revokes nothing`; e2e-faults `Sign-in with
  the database down fails closed`.
- **Residual.** Portal sign-out still does not end the Keycloak SSO session (no end-session call; real realm: Requires
  Mark). No idle timeout (absolute 8 h only), no list of sessions in the UI. `open_session` is executable by
  `portal_app`, so a holder of the app's database credential can mint a session for any subject, the same trust as a
  holder of `PORTAL_SESSION_KEY`. Payload admin sessions (Payload JWT) are separate and unchanged.

### 5.1 Ruled out (counterevidence)
- **SQL injection:** bind parameters only (`withActor`, repo); Semgrep `portal-sql-string-interpolation`; the only
  interpolated constant is `J_SELECT_P`.
- **Command / code execution, deserialisation:** no `child_process`, `eval`, `Function` or unsafe parser on request data
  in `src/`; bodies go through `JSON.parse` + the strict validator.
- **SSRF:** no server-side fetch of a request-supplied URL (Keycloak endpoints come from configuration only).
- **Open redirect:** redirects go to `origin()` or a same-origin path pattern (`auth/dev`, `auth/callback`; ASVS 3.7.2).
- **XSS / SSTI:** React text rendering, no `dangerouslySetInnerHTML` (Semgrep rule), nonce CSP; `{{…}}` templates are
  filled with a fixed-key `replace`, not an engine.
- **IDOR (cross-tenant):** authz matrix (653 probes at M11) plus RLS; nothing new in M12 routes (the sessions functions
  are keyed by subject **and** session id).

### 5.2 M12 other changes with a security bearing
- Chat: the live log (`role="log"`, polite) no longer nests a `role="alert"` error note, which screen readers announced
  twice (`src/components/ChatDiscovery.tsx`); e2e-m12 `Conversation: an error note is announced by the log only`.
- Journey templates are read published-only by the runtime and written by `experience_admin` only (unit-m12; F10
  pattern); an invalid or missing template falls back to the built-in one, so the customer always sees the real stage.

### 5.3 Decepticon tool run
`.github/workflows/decepticon.yml` is manual-dispatch only and **not yet run: it needs a repository secret
(`ANTHROPIC_API_KEY`, paid model usage) that Ram adds; upstream removed the standalone scan action after commit
`8d4f4f6`**, so the workflow pins that commit and the 1.5.2 CLI. Until it has run it is **never counted as a pass**: the
job's first step fails with "Decepticon scan not run" when the secret is missing, and no CI gate depends on it.

### 5.4 Final CI evidence (M12)
Run **53084018266** on `1b93a3c` (branch `m12`, PR #3): **9 of 9 jobs green**
(https://github.com/dataanalystram/wigmore-portal/actions/runs/53084018266). Counts below are read from each job's log.

| Job (id) | Result |
|---|---|
| `test` (164380267728) | unit 82/82, contract 31/31, guard 5/5; migrate-verified 3 Payload + 8 portal, `portal_app` non-privileged, RLS forced; db-test 27/27, db-m10 8/8, db-m11 10/10; M12 tests: unit-m12 7/7, db-m12 11/11; client bundle (production) 89 files clean; headers-check 219 passed, 0 failed; production `POST /auth/dev` json 404, form 404, persona markup on `/sign-in` 0; e2e (Chromium) 36/36, axe pages 68; e2e-m10 (full) 14/14; e2e-m11 16/16; e2e-m12 7/7; authz matrix 983 passed, 0 failed (session 18, csrf 78, authn 17, input 54, idor 653, role 26, payload 29, pages 108); e2e-faults 4/4 |
| `e2e-xbrowser (firefox)` (164380267801) | e2e 36/36, axe pages 68, 0 console error lines; e2e-m10 (core) 9/9 |
| `e2e-xbrowser (webkit)` (164380267690) | e2e 36/36, axe pages 68; e2e-m10 (core) 9/9. **PARTIAL 1** (workaround, not a pass of the original step): the Runner-controls reload step runs as `goto(same URL)` because of the upstream WebKit 26 build 2215 reload crash. Console: 68 error lines, all classified (2 expected 4xx from negative tests, 1 documented WebKit prefetch abort, 65 screenshot-injected `<style>` CSP refusals), 0 other |
| `e2e-admin` (164380267723) | Chromium 20/20 (includes the two journey-template tests) |
| `migration-snapshot` (164380267819) | snapshot current: `migrate:create` generated nothing |
| `dependencies` (164380267411) | npm audit (production): critical 0, high 0, moderate 5, low 0; supply-chain-check 147 passed, 0 failed; SBOM CycloneDX 1.5, 478 components (artifact `sbom-cyclonedx`, id 18378109891) |
| `static-analysis` (164380267598) | Semgrep 1.183.0: 151 rules on 184 files, 0 findings |
| `secrets-scan` (164380267968) | gitleaks: no leaks found |
| `compose-smoke` (164380267706) | app container healthy; `/sign-in` 200, `/admin` 200 (login redirect), `/admin/login` 200 |

Per browser: Chromium e2e 36/36 + m10 14/14 + m11 16/16 + m12 7/7 + admin 20/20; Firefox e2e 36/36 + m10 core 9/9;
WebKit e2e 36/36 (1 PARTIAL as above) + m10 core 9/9. M12 e2e runs in Chromium only.
The docs-only commit that records this run has its own CI run, named in PR #3.
