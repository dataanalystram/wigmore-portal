# Milestone reports

Rule (prompt §22, docs/adr/0004): a test counts as passed only if it actually ran.
- **Local** means the build sandbox. The sandbox (~1.8 GB RAM) cannot run `npm ci`, `next build` or e2e; those run only in CI.
- **CI** means GitHub Actions, workflow `ci.yml`. **Final run for M0–M11: 53049168612** on commit `4c4bff3` (branch `m11`, PR #2, 31 Dec 2026): all nine jobs succeeded (counts in the M11 closeout below). The table that follows is the M9 record (run 52832235165) and is kept as it was; each milestone heading now names the CI run and suites that cover it. The documentation commit after 53049168612 is verified by its own run (PR #2 description).

| Suite | Where | Result |
|---|---|---|
| Typecheck (`tsc --noEmit`) | CI 52832235165 / test | pass |
| Unit (`scripts/unit-test.ts`) | CI 52832235165 / test | **37 pass, 0 fail** (new: 7 × 7 proposal transition matrix; outcome meter scale) |
| Guard (`scripts/guard-test.ts`) | CI 52832235165 / test | **5 pass, 0 fail** |
| Migrations verified + seed (run twice; immutability trigger re-enabled) | CI 52832235165 / test | pass: 1 Payload + 4 portal migrations recorded, `portal_app` non-privileged, RLS forced on all portal tables |
| DB/integration as `portal_app` (`scripts/db-test.ts`) | CI 52832235165 / test | **25 pass, 0 fail** (new: review outcomes, terminal states, review-row trigger) |
| Production-profile build + client bundle scan | CI 52832235165 / test | build ok, no build warnings; **84 files clean** |
| Production build serves no persona sign-in | CI 52832235165 / test | POST /auth/dev json **404**, form **404**; persona markup on /sign-in **0** |
| HTTP security headers and nonce CSP (`scripts/security/headers-check.mjs`) | CI 52832235165 / test | **174 pass, 0 fail** (4 portal pages + 404 page with per-response nonce on every script, redirects, API answers, Payload admin and REST) |
| E2E (`scripts/e2e.mjs`) | CI 52832235165 / test | **35 pass, 0 fail**: S1–S8, negatives, coverage checks, **4 continuous workflow runs (one per objective family)**, design checks, console check; axe on **68** page states, **0 violations of any impact**; id/test-id crawler on **68** page states, 0 duplicates |
| Console errors across every e2e page | CI 52832235165 / test | **0** errors other than the 9 expected `404` resource lines of the negative tests (recorded in `test-results/e2e.json`) |
| E2E faults, database stopped (`scripts/e2e-faults.mjs`) | CI 52832235165 / test | **3 pass, 0 fail** (desktop, tablet, mobile) |
| npm audit gate (`scripts/audit-check.mjs`) | CI 52832235165 / dependencies | pass |
| gitleaks 8.30.1 | CI 52832235165 / secrets-scan | pass |
| Semgrep 1.183.0 (typescript, nextjs, owasp-top-ten, nodejs, secrets) | CI 52832235165 / static-analysis | pass |

Screenshots: the `evidence` artifact of run 52832235165 (68 PNGs), committed to `docs/screenshots/`.

## M0: Understand and design: complete
**Implemented:**
- `docs/M0-CHECKPOINT.md`: research, reuse assessment, experience design (Mermaid), architecture, ERD, access matrix, threat model, plan, assumptions, and deviations from the V3 board (D1–D10, aligned with all 18 board tabs).
- `docs/DECISIONS.md` (ADR-001 to ADR-010) and `docs/adr/0001–0004` (research-backed, with URLs).

**Reused:** site stack, tokens, roles helper, identifiers convention, uuidv7, Wigmore ID pattern, logRedact, rate limiter, trust fingerprints, CI conventions.

**Tests:** none (documentation).

**Confidence and known limits:**
- High for the reuse assessment, which comes from reading the existing website's code (a read-only clone; that repository is private and is not named here).
- Medium for the enterprise research: Trumpet and Oracle were not opened.
- Galleries were verified, but only a few were browsed in depth.

## M1: Portal foundation: complete in CI (run 53049168612); real Keycloak sign-in UNTESTED; `__Host-` cookie Partial
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** `migrate-verified` (portal_app NOSUPERUSER/NOBYPASSRLS, RLS forced on all portal tables, 7/7 portal migrations); DB as `portal_app` (`scripts/db-test.ts` 26/26: zero rows without scope, WITH CHECK rejection, append-only refusals, IDOR); guard 5/5 (persona switcher not buildable for production, session sealing); production build `/auth/dev` 404/404 with no persona markup; headers/CSP 174 passed 0 failed; e2e `IDOR` and `Rate limits` (Chromium 35/35, and in jobs `e2e-xbrowser (firefox)` 164267044562 35/35 and `(webkit)` 164267044358 35/35); the shell and role-aware navigation in e2e `Navigation` and `Access matrix`. Keycloak: the OIDC adapter is covered by contract tests against a local JWKS only; real realm sign-in is UNTESTED (no realm/client, Requires Mark). `__Host-` cookies: Partial until https hosting exists.

**At the time (M1, local only):**
**Implemented:**
- The portal schema with ENABLED and FORCED RLS, `portal_app` (NOSUPERUSER, NOBYPASSRLS), append-only grants, and approval/immutability triggers.
- Transaction-local scope (`withActor`).
- A Keycloak OIDC adapter mirroring Wigmore ID, a sealed session cookie, and a build-time-gated persona switcher.
- Shell, role-aware navigation and token CSS.
- Experience API wrapper: Origin and content-type CSRF guard, 16 KB cap, strict validator, rate limit.

**Tests run:** tsc clean; guard 5/5; migrations verified; DB RLS tests within the 24/24.

**Confidence and known limits:**
- RLS: high. It is tested as `portal_app` (zero rows with no scope, WITH CHECK rejection, append-only permission errors).
- Keycloak: unit-level only. There is no Keycloak in the sandbox, and the realm/client is **Requires Mark**.
- Cookies are not `__Host-` prefixed until https hosting exists.
- The UI shell has not been rendered (build blocked).

## M2: Experience configuration: complete in CI (run 53049168612); ontology references Partial (placeholders)
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** Payload migrations 2/2 and `migration-snapshot` 164267044284 ("migrate:create generated nothing"); the fictional seed runs before every e2e suite and in compose-smoke; DB `rule versioning`; real Payload admin UI in job `e2e-admin` 164267044076 16/16 (collections edited through `/admin`, drafts not live, versions, restore). Ontology references stay placeholders (Requires Mark). There is still no journey-template collection (pathway + key, documented).

**At the time (M2, local only):**
**Implemented:**
- 8 Payload collections: objectives, question sets (key@version), pathways, rules (drafts plus a `ruleVersion` incremented on publish), content variants, engagement templates, packages (fictional locked) and users.
- Payload migration `20261230_133514_init`.
- Idempotent fictional seed for all 8 scenarios.

**Tests run:** migration verified; seed completed; DB test "rule versioning" passed.

**Confidence and known limits:**
- Payload admin UI rendering is not verified (build blocked).
- Ontology references are placeholders.
- There is no separate journey-template collection: a key on the objective plus `pathways` covers it (documented).

## M3: Adaptive discovery: complete in CI (run 53049168612); one WebKit step Partial
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** unit branching/navigation/summary/validation (73/73 across `unit`, `unit-m10`, `unit-m11`); DB answers + revisions, rollback, rule logs; the browser runner in e2e `S1` (inline and server 422 validation) and `Runner controls` (text answer, back, jump list, progress, reload, correct from summary) in Chromium, Firefox (164267044562) and WebKit (164267044358); the conversation over the same engine in e2e-m11 (16/16). Partial: on WebKit the runner's reload step runs as a goto of the same URL (Playwright 1.56.1 WebKit crash, see M11 closeout).

**At the time (M3, local only):**
**Implemented:**
- Pure engine (conditions, visibility, branching, validation, navigation, progress, summary).
- Server re-validation against the current branch; answer, revision and event in one transaction; answers lock in review.
- Client runner with stepper, autosave state, back, jump-to-revise, unknown/NA and inline errors.

**Tests run:**
- Unit: 9 branching/navigation/summary tests and 5 validation tests.
- DB: "answers saved with revisions", "validation failure stores nothing", "transaction rollback", "Skilljar rule logs id + version".

**Confidence and known limits:** high for the logic. The browser runner is **not yet exercised** (E2E blocked).

## M4: Personalisation: complete in CI (run 53049168612)
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** unit conditions/eligibility/ranking/fallback/default; DB rule versioning and decision logs; e2e `S8` (simulate → publish → edit → roll back, customer sees it) and `Rule console` (disable/enable, drafts toggle) in all three engines; e2e-m10 Chromium 14/14; `e2e-admin` 164267044076 (invalid rule refused, simulation with a custom context, publish, Payload restore = rule version 3).

**At the time (M4, local only):**
**Implemented:**
- Decision pipeline with placements (next action, content).
- Eligibility: status, dates, audience, frequency.
- Deterministic ranking, fallback and neutral default.
- Decision logs with rule id, version and correlation id.
- Rule console: draft edit, simulation on synthetic context (logged as `simulated`), publish, disable, enable, and rollback as a new version.

**Tests run:**
- Unit: conditions, eligibility, ranking, decide/fallback/default, resume versus first visit, unauthorised → no decision.
- DB: rule versioning, Skilljar rule log.

**Confidence and known limits:**
- Rollback and the console have not run in a browser.
- The rule editor covers priority and label. Full field editing is in Payload admin.

## M5: Recommendations and commercial workflow: complete in CI (run 53049168612); multi-level approval not built (Requires Mark)
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** unit recommendations, roadmap, 7 × 7 transition matrix, fingerprint, fictional-pricing guard; DB approvals, immutability, stale fingerprint 409, self-approval trigger; e2e `S1`, `S7` and `Proposal lifecycle` (revise → v2, request changes, resubmit, self-approval refused) in all three engines.

**At the time (M5, local only):**
**Implemented:**
- Recommendation through the Axiom ports (local deterministic adapter), labelled as seeded.
- Roadmap through the idempotent workflow executor.
- Draft proposal with fictional pricing.
- Submit → assigned-approver review → fingerprinted approval → approved version immutable → customer accept → delivery set-up.

**Tests run:**
- Unit: recommendations (education ×3, migration ×2, retention, insufficient evidence), roadmap, transitions, fingerprint, fictional-pricing guard.
- DB: author/customer/unassigned approver refused, stale fingerprint 409, approved version immutable even for the DB owner, revise-after-approval 409, second approval refused, trigger blocks self-approval and status forgery.

**Confidence and known limits:**
- High for governance.
- Only one approval level (a multi-level authority matrix is **Requires Mark**).

## M6: Customer workspace: complete in CI (run 53049168612); real email delivery UNTESTED
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** e2e `S2`–`S6` and `Responsive × reduced motion` (15 screens × 3 breakpoints, axe on 68 page states, 0 violations) in all three engines; DB dedupe, reminder sweep (preview, opted-in only), pilot metrics; e2e-faults 3/3. Email is a preview adapter: delivery UNTESTED. The on-track threshold is a placeholder (Requires Mark).

**At the time (M6, local only):**
**Implemented:**
- Overview: next action, content placement, objectives, proposals, milestones with delay detection, outcomes, activity, pilot metrics.
- Journey tabs; messages; account preferences.
- Milestone delay → consultant notification (dedupe); outcome evidence.
- Reminder sweep with an email preview adapter and consent check.

**Tests run:** DB "dedupe", "reminder sweep previews once and only for an opted-in contact", "pilot metrics from timestamps"; unit outcome maths.

**Confidence and known limits:**
- Pages have not been rendered (build blocked).
- The on-track threshold (≥50 % of span) is a placeholder (Requires Mark).

## M7: Integration readiness: Partial: ports and local adapters complete in CI (run 53049168612); real adapters not built, real Keycloak UNTESTED
**CI evidence (run 53049168612, job `test` 164267043869 unless named):** contract tests `scripts/contract-test.ts` 27/27 (ports against the local adapters and a fake LangGraph runtime: idempotent executor, retry in place); unit classifier and role mapping; DB workflow idempotency. Neo4j, Axiom and LangGraph adapters are not built (by design); the Keycloak adapter has not met a real realm.

**At the time (M7, local only):**
**Implemented:**
- `src/integration/ports.ts` (8 typed ports) and `local.ts` (deterministic adapters, idempotent executor).
- Keycloak adapter and role mapping.

**Tests run:** unit classifier and role mapping; DB workflow idempotency.

**Confidence and known limits:**
- Contract tests run against the local adapters only.
- Neo4j, Axiom and LangGraph adapters are not built (by design).

## M8: Validation: complete in CI (run 52810235854)

Path to green (each run cited; counts are the e2e check totals):
| Run | Commit | E2E | What it showed / what changed |
|---|---|---|---|
| 52792966707 | 6a910ca | 18/29 | Starting point |
| 52799571288 | 9793a63 | 23/29 | axe fixes held (stepper `role="group"`, skeleton `role="status"`, targets now printed); IDOR probe printed the real answers: milestone write by non-consultants **403 for both** the other org's id and a random id, outcome write by prospect/AE/partner/admin **403 for both** (no leak, but not 404) |
| 52800889359 | 883665c | 27/29 | Server fix: milestone and outcome writes look up under RLS before the role check, so other-org and nonexistent ids both answer 404 with the same body; tablet nav overflow fixed |
| 52802414043 | ff4de17 | 28/29 | jsonb probe query fixed; mobile proposal overflow fixed |
| 52803874290 | bd8ec39 | 28/29 | Design pass 1; axe `scrollable-region-focusable` on mobile tables |
| 52808688918 | 0f98b1b | 28/29 | Focusable table regions; design pass 2; mobile rules overflow 315px (sr-only header escaped the scroller) |
| **52810235854** | **89311ff** | **29/29** | `.table-wrap` contains its sr-only cells. All jobs green |

Covered and green in 52810235854:
- **8 scenarios through approval, each with its persona:** S1 prospect Priya (objective-first entry → no-LMS discovery with inline and server 422 validation → recommendation → proposal → submit) and S1 approver Avery (review → approve exact version → customer accepts → milestones); S2 customer Sam (resume rule → Skilljar optimisation); S3 customer Mara (CS migration) and partner Pat (grant scope); S4 customer Theo (delayed milestone → corrective rule; outcome evidence recorded); S5 Gainsight AE Alex (catalogue; selection pathway); S6 consultant Cora (delegation scope; reminder preview); S7 approver Avery (consultant-authored Contoso draft, stale fingerprint refused, approve); S8 admin Ezra (simulate → publish → edit → roll back; customer sees it).
- **S1 self-approval rejection** (prospect → 403), the approval chain (S1, S7), and the **full proposal lifecycle** (revise → v2, request changes needs a comment, resubmit, approver approving a version they authored → 403 and not approved).
- **Responsive:** 15 screens × desktop 1440×900, tablet 834×1112, mobile 390×844 with reduced motion: HTTP 200, real screen, no horizontal overflow, no clipped text, axe clean.
- **Duplicate-id crawler and axe on every page state visited (68).**
- **Reduced motion** (`--dur-base` 0s, button transitions 0) and **keyboard only** (Enter on Save moves focus to the next question heading within 3 s; Tab reaches all 4 primary nav links; skip link first with visible focus ring).
- **IDOR:** 7 outsider personas × milestone, outcome and proposal writes: other-org id and random id both 404 with identical bodies (21 pairs); no outsider write reached the database.
- **Rate limiting:** with `PORTAL_TRUSTED_PROXY` unset, rotating spoofed `x-real-ip`/`x-forwarded-for` on every request still hit 429 (classify after 29 OK in the shared window, dev sign-in after 25 OK); a signed-in caller keeps their own per-principal bucket.

UNTESTED (reason):
- Behind a real trusted proxy (`PORTAL_TRUSTED_PROXY=enabled`): unit-tested only; no proxy in CI.
- Real Keycloak sign-in: no realm or client exists yet (Requires Mark).
- HTTP security headers / CSP over the wire: tested since M9 (headers-check in CI).
- A manual screen-reader pass (VoiceOver/NVDA): axe and keyboard checks are automated only.
- Real browsers other than Playwright Chromium (Safari, Firefox, real phones).
- Email delivery: preview adapter only, by design.


## M9: Workflow definition, hardening and design pass 5: complete in CI (run 52832235165)

**Implemented:**
- `docs/WORKFLOW.md`: the end-to-end workflow (10 steps with personas, entry/exit, states, data, audit, permissions, errors, screens, routes, test ids), journey / proposal / approval / rule state machines, persona hand-offs, and a gap table (G1–G35) against the prompt, the source notes and the V3 board, labelled Confirmed / Proposal / Requires Mark.
- Commercial review gains **decline** (terminal) next to approve and return-for-changes; withdraw in the UI; a new draft (v1) after a decline or withdrawal; a returned version is revised before it is resubmitted. Migration `004`: review outcomes need a review row, terminal proposals never change, enforced by the database even for the owner.
- Journey reaches **Measure** on the first measured actual; outcomes get a measurement period at acceptance; customers get an acceptance next action (`proposal-approved-accept`, board 07); corrective and acceptance actions link to the journey they are about; the approver is notified once per submission round; authors get a portal message with the reviewer's comment; audit rows for allowed writes.
- Security: per-request **nonce CSP** without script `'unsafe-inline'` for every portal page (`src/proxy.ts`), COOP header, unmatched URLs rendered per request, and a CI headers check. Payload admin keeps a static policy (documented).
- Design pass 5: hero preview from live configuration, one status per object, toasts anchored to the content column, rule column, simulator labels, mobile tab hint, evidence chip, outcome meter beyond target.
- CI hygiene: Node 24 `upload-artifact` v6, per-profile Next.js build caches, Postgres password auth for local connections, git default branch, no concurrent queries on one pg client, Payload preview-only email adapter, tsconfig include, Payload's dev-only experiment flag dropped from production builds.

Path to green:
| Run | Commit | Result | What it showed / what changed |
|---|---|---|---|
| 52828867636 | 5e5a2ae | test failed at headers-check (173/174) | The static `/_not-found` page's scripts had no nonce → catch-all route renders unmatched URLs per request |
| 52829394175 | 5a5208e | e2e 33/35 | Headers 174/174. `Workflow general` resubmitted an unchanged returned version → 500 (approvals UNIQUE per approver and version), caught again by the console check → a returned version must be revised first |
| 52830721364 | 834f001 | e2e 34/35 | Tab-hint check read the fade mid-transition → the check waits for it |
| **52832235165** | **03fe0bd** | **all green** | Design pass 5 round 1 fixes included |

**Remaining warnings in the CI log, not fixable without changing the pinned stack:** `npm warn deprecated` for `@esbuild-kit/esm-loader`, `@esbuild-kit/core-utils` (transitive through Payload's database adapter) and `node-domexception` (transitive). PostgreSQL `ERROR` lines in the service log are the database refusals the DB tests provoke on purpose.

UNTESTED (reason):
- Behind a real trusted proxy (`PORTAL_TRUSTED_PROXY=enabled`): unit-tested only; no proxy in CI.
- Real Keycloak sign-in: no realm or client exists yet (Requires Mark).
- Payload admin UI under its CSP in a browser beyond opening `/admin` from the nav (no admin e2e flow).
- `docker compose up`: no Docker in the sandbox; CI uses service containers.
- A manual screen-reader pass (VoiceOver/NVDA): axe and keyboard checks are automated only.
- Real browsers other than Playwright Chromium (Safari, Firefox, real phones).
- Email delivery: preview adapter only, by design.


## M10: Personalisation and engagement completion: complete in CI (run 52858060005)

Scope: Ram's ten M10 requirements (personalisation configuration, persona experiences, website personalisation,
in-app engagement, multichannel, evidence, end-to-end coverage, design and accessibility, security and regression,
delivery boundaries). Requirement-by-requirement status: `docs/COVERAGE-MATRIX.md` (68 done with ci evidence, 4 partial, 5 simulated by design, 4 requires mark, 3 untested of 84 rows).

**Implemented:**
- Payload-configurable rules gain `placement` (next action, content, banner, tooltip, checklist, card, notification),
  `frequency` (cap per window, cooldown, max impressions, suppress after dismiss) and a performance-consent gate;
  `engagement-templates` gain in-app kinds, anchors, CTAs, dismissibility and checklist steps. Migration
  `20261230_220000_m10_engagement` (hand-reviewed) with its Payload schema snapshot.
- Rule preview: every rule's eligibility gates and leaf conditions with the value seen; refusals name the reason
  (audience, consent, suppression).
- Persona experiences for prospect, customer, Gainsight AE, consultant, partner and approver: modules, order, headline,
  lead, recommended card, next action and focus stages from authorised facts.
- Website personalisation on the existing architecture: the website's `/track` contract and `wig_consent` format
  mirrored in the portal; events stored as `web:*` journey events; no CDP, website repository untouched
  (`docs/WEBSITE-PERSONALISATION.md`).
- One reusable `Engagement` component (toggletip, banner, checklist, notification, card); impressions, clicks,
  dismissals and completions recorded against the decision correlation id.
- Multichannel: one help request → portal message and in-app notice to the customer, internal notice to the delegated
  consultant, email preview or suppression by preference and consent; dedupe per event, journey, rule, template,
  channel, recipient and period.
- Evidence view `/internal/evidence`: decisions with rule versions and reasons, impressions, interactions, dismissals,
  completions and channel deliveries, filtered, in the actor's RLS scope.
- `docs/INTERACTION-INVENTORY.md` (crawl of 17 pages × 9 personas), `docs/COVERAGE-MATRIX.md`,
  `docs/DECISION-REGISTER.md` (18 leadership decisions), design review rounds 1–2.
- CI: `migration-snapshot` job (Payload `migrate:create` must generate nothing); e2e-m10 in Chromium (full) and Firefox
  and WebKit (core subset); evidence artifact carries `screenshots/m10/<browser>/` and `interactions.json`.

**This pass (after commit 17fa276):**
- e2e waits for hydration before keyboard input (multichannel notice dismiss failed when Enter landed before hydration);
  evidence outcome select widened ("Any outcome" was clipped at desktop).
- gitleaks: a sentence in `docs/DECISION-REGISTER.md` read as a generic API key (prose, entropy 3.5). Reworded; that one
  reviewed fingerprint is in `.gitleaksignore` because the commit is in history. No rule or path allowlisted.
- Payload migration snapshot regenerated in CI (run 52853576986): the SQL Payload generated was the hand-written M10
  migration's 24 statements, so the snapshot was committed and drift now fails CI.
- `npm audit` gate: js-yaml 4.3.2 → 4.3.3 (GHSA-2xrw-5p2q-h55j, high, published 30 Dec 2026 21:02 UTC), a transitive
  patch inside `^4.1.0` (lockfile only; no direct dependency changed).
- Design round 2 (screenshots of run 52850708857): see `docs/DESIGN-REVIEW.md` M10.
- Interaction inventory found one broken control: **Correct** on the discovery summary opened the saved position, not
  the question. It now opens that question (`?q=`), asserted by e2e. Evidence trigger, outcome and days filters, which
  were only rendered, are now exercised.
- WebKit: see the documented difference below.

**Path to green:**
| Run | Commit | Result | What it showed / what changed |
|---|---|---|---|
| 52848252390 | bb191d6 | failure | first M10 e2e run |
| 52848550220 | 17fa276 | `test` failed: m10 Chromium 12/14 | notice dismissed before hydration; "Any outcome" clipped → waits for hydration, wider select (b7166ce) |
| 52850708857 | b7166ce | `secrets-scan` failed; m10 Chromium 14/14, Firefox 9/9, WebKit 8/9 | gitleaks false positive; WebKit reported cancelled prefetches on `/internal` as uncaught errors → reword + fingerprint; wait for idle before leaving (41d0b85) |
| 52853576986 | 41d0b85 | `migration-snapshot` failed (expected: no snapshot yet), WebKit 8/9 | the same WebKit error moved to `/workspace/messages` (second failed attempt to avoid it) → documented WebKit difference; snapshot committed (d601224) |
| 52855775438 | d601224 | `dependencies` failed; everything else green (m10 Chromium 14/14, Firefox 9/9, WebKit 9/9 with 0 prefetch lines) | new js-yaml advisory → lockfile patch; docs, inventory and screenshots |
| **52858060005** | **47a058e** | **all green**: secrets-scan, dependencies, static-analysis, migration-snapshot, test (WebKit 0 prefetch lines) | final PR head evidence; inventory regenerated from its `interactions.json` (identical to 52855775438) |
| **52863717093** | **4f36dde** (merge of PR #1, main) | **all green** | M10 baseline on main, see below |

**Counts in run 52858060005 (job `test`):** unit 56/56, contract 27/27, guard 5/5, DB as `portal_app` 32/32 (25 + 7),
headers/CSP 174/174, client bundle scan clean, e2e Chromium 35/35, e2e-m10 Chromium full 14/14, e2e-faults 3/3,
e2e-m10 Firefox core 9/9, e2e-m10 WebKit core 9/9.

**Documented browser-specific difference (WebKit):** Playwright's WebKit on Linux reports a Next.js RSC prefetch
(`?_rsc=`) that a navigation cancels as an uncaught "… due to access control checks." error. Chromium and Firefox report
nothing for the same steps. Two attempts to avoid it by waiting for the network to go idle only moved it to the next page
left mid-prefetch (runs 52850708857, 52853576986), so per the stop rule it is now counted, not chased: the console check
in WebKit sets aside that exact message shape and writes every instance to `e2e-m10-webkit-console.json`
(`webkitPrefetchAborts`); any other error still fails. It is intermittent: run 52855775438 had 0 such lines, run 52858060005 had 0. Whether real Safari does
the same is UNTESTED.

UNTESTED (reason):
- Real Safari, real phones and tablets: CI has Playwright WebKit on Linux only, which is not Safari.
- A manual screen-reader pass (VoiceOver/NVDA): axe and keyboard checks are automated only.
- Payload admin UI flows (editing a rule or template in `/admin`) under its CSP: only the link is checked.
- Real Keycloak sign-in: no realm or client (DR-A1). Real email delivery: preview adapter only (DR-P4).
- Behind a real trusted proxy (`PORTAL_TRUSTED_PROXY=enabled`): unit-tested only.
- The 35 older e2e tests in Firefox and WebKit: only the e2e-m10 core subset runs there.
- `docker compose up`: no Docker in the sandbox; CI uses service containers.

### M10 baseline (main)

Main is at `4f36dde42c3d41da7abd3012cefc705974e110b6` (merge of PR #1). Push run **52863717093** on that commit: all
five jobs succeeded (test 163651472780, static-analysis 163651473043, dependencies 163651473121, secrets-scan
163651473203, migration-snapshot 163651473211). Counts from the log of job 163651472780: unit 56/56, contract 27/27,
guard 5/5, DB as `portal_app` 32/32 (25 + 7), portal migrations 5/5 recorded, headers/CSP 174 passed 0 failed,
production build `/auth/dev` 404/404 with no persona markup, e2e Chromium 35/35 (axe pages 68, id/test-id pages 68),
e2e-m10 Chromium full 14/14, e2e-faults 3/3, e2e-m10 Firefox core 9/9, e2e-m10 WebKit core 9/9. M11 branches from here.

## M11: Conversational discovery, outcome verification, engagement-to-outcome evidence, human workflows, admin UI verification, website demo: complete in CI (run 53049168612, all 9 jobs green; one WebKit step Partial)

Branch `m11`, PR #2. Items 7–10 (docker compose in CI, the 35 older e2e tests in Firefox and WebKit, the
decision-register consolidation, the final matrix and freeze) are recorded in "M11 items 7–10" at the end of this section.

**Items 1–4 (built earlier in M11):** conversational discovery (`/workspace/chat`, `?mode=chat`); outcome verification
(`db/portal/006`, versioned results, return with a reason, reviewer rules in the database); the engagement-to-outcome
evidence chain (observed association with stated denominators, DR-M11-3); assigned actions for human workflows
(`db/portal/007`, demonstration routing DR-M11-4, append-only history, assignee-only moves).

**Fixes in this pass:**
- `moveAction` read the row with `SELECT … FOR UPDATE`, which applies the assignee-only UPDATE policy, so a person who
  could see an action but not move it got 404 instead of 403. The row is now read without a lock, refused with 403 if
  visible but not permitted, and locked (and re-checked) only for a permitted move. A row in another organisation is
  still an identical 404.
- Denials were audited inside the transaction their HttpError rolled back, so none persisted. `repo.tx` now remembers
  the denials a transaction recorded and writes them again in a small transaction of their own after a rollback
  (all services, not only actions). DB test: the customer's 403 and the outsider's 404 are each in `audit_events`, the
  out-of-scope one without an organisation.
- The DB test files ended with `process.exit(0)` in `after()`, which cut off the report of each file's **last** test:
  CI showed 25/26, 7/8 and 9/10. The M10 baseline above ("DB 32/32 (25 + 7)") therefore missed two tests. Pools are now
  closed instead. The hidden M10 test then failed: its approver-scope assertion listed Contoso and Northwind, but the
  approver persona was always also assigned to Tailspin; it now checks against the persona's own memberships.

**Item 5: real Payload admin UI verification (`scripts/e2e-admin.mjs`, CI job `e2e-admin`, Chromium).** The suite
types into `/admin` forms and saves with Payload's own buttons; REST reads with the admin's session only check what the
UI saved. It covers: admin login with the seeded admin (per-run password in CI); objective created as a draft and
edited (two versions); the draft not live (not on `/`, `/explore/<key>` 404, not in REST without a session); a
question set with a conditional branch (`visibleWhen`) in the array editor; the journey template (pathway roadmap);
an in-app engagement template; an invalid rule (action type not allowed) refused with a visible error toast and the
field flagged; the valid rule saved as a draft; simulation in the rule console with a custom synthetic context (draft
selected only with drafts included; malformed context JSON refused); publish; **end to end with no code change**: the
customer persona starts the new objective, the conditional question appears only for "resellers", the journey is
pinned to the new question set and the overview shows the new banner from the new rule; rule versioning (a draft edit
is not live, publishing makes version 2 live); rollback with Payload's native "Restore this version" (the first
version's banner is live again; the restore runs the publish hook, so it is recorded as rule version 3, matching the
rule console's rollback-as-new-version); a non-admin customer and the portal administrator persona both get the Payload
login, and REST refuses rules and users (403); no console errors.
- CSP, narrowly: Payload's JSON editor (Monaco) loaded from cdn.jsdelivr.net, which the admin CSP blocks, so every JSON
  field stayed on a placeholder (run 52879730043: 4 blocked loads, 17 Monaco initialisation errors). Payload inlines
  its own Monaco loader, so `loader.config()` cannot reach it; the admin provider `src/components/admin/MonacoLocal.tsx`
  loads the copy already installed with Payload from `/vendor/monaco/vs` (copied by `scripts/vendor-monaco.mjs` on
  install) into `window.monaco` before the admin renders, which Payload's loader then uses. The admin policy adds only
  `worker-src 'self' blob:`; the default gravatar avatar (blocked by `img-src 'self'`) is replaced by Payload's built-in
  one. No CDN is allowed. DR-M11-5; WORKFLOW G-CSP-ADMIN.
- Drafts are now validated too (`versions.drafts.validate`), because drafts are simulated in the rule console.
- "Journey template" here is the pathway (roadmap stages) linked to the objective: `journeyTemplateKey` on an objective
  is still a stored key with one value (`standard`) and no collection behind it (known gap).

**Item 6: website personalisation demo (`/demo/website`).** Labelled "Local integration demo — not the public
website", not served when `PORTAL_ENV=production`. Same `wig_consent` cookie and `/track` contract; anonymous `wig_aid`
only with consent, remembered in process memory only; never reads the portal session or writes the database; approved
Payload variants with consent, the generic `default-catalogue` otherwise. e2e: consent absent, granted then withdrawn,
denied (direct `/track` → 204, cross-origin → 403), and a signed-in person gets no `web:*` event and no name on the page.
`docs/WEBSITE-PERSONALISATION.md` §6, DR-M11-6.

**CI counts (run 52882615514):** all six jobs succeeded on `84ace8ec82a52636b7738ae253f5d36b0cd63132`: test 163714917685, e2e-admin
163714917518, migration-snapshot 163714917857, static-analysis 163714917922, dependencies 163714917946, secrets-scan
163714918059. From the test job log: unit 73/73 (unit, unit-m10, unit-m11 in one run), contract 27/27, guard 5/5,
portal migrations 7/7 recorded, DB as `portal_app` 44/44 (db 26/26, db-m10 8/8, db-m11 10/10, every file's last test
now reported), headers/CSP 174 passed 0 failed, production build `/auth/dev` 404/404 with no persona markup, e2e
Chromium 35/35 (axe pages 68, id/test-id pages 68), e2e-m10 Chromium full 14/14, e2e-m11 Chromium 16/16 (12 items 1–4
+ 4 website demo), e2e-faults 3/3, e2e-m10 Firefox core 9/9, e2e-m10 WebKit core 9/9. From the e2e-admin job:
e2e-admin Chromium 16/16, console 0 errors (2 expected 4xx lines from the non-admin refusals), self-hosted Monaco
loader HTTP 200. Firefox and WebKit run only the e2e-m10 core subset (item 8 extends them).

### M11 items 7–10 (31 Dec 2026, early morning)

**Correction carried from the fix pass (DB counts).** The M10 figure "DB 32/32 (25 + 7)" was what CI *reported*, not
what ran: `scripts/db-test.ts` and `scripts/db-m10-test.ts` ended with `process.exit(0)` in `after()`, which cut off the
report of each file's last test, so 32 of 34 defined tests were reported (main run 52863717093, job log: `# tests 25`,
`# tests 7`). The exit is gone; every file now reports all of its tests (see the counts below). One of the two hidden
tests then failed on a stale assertion and was fixed (a6a1612).

**Item 7: Docker Compose portability.** `docker-compose.yml` now runs Postgres 17 and the app (`Dockerfile`:
`node:22-bookworm-slim`, runs as the image's `node` user, single stage so migrations and the seed run in the container).
Non-secret settings come from `.env.example`; the three secrets (`PAYLOAD_SECRET`, `PORTAL_SESSION_KEY`,
`PORTAL_APP_PASSWORD`) are required `${VAR:?}` values from a gitignored `.env` and the compose file has none of its own
(the CI job checks both). CI job `compose-smoke` on a stock GitHub-hosted runner: `docker compose up -d --build`, waits for
both health checks, runs Payload and portal migrations and the seed inside the app container, then checks `/`,
`/workspace` signed out, `/sign-in` and `/admin`, and tears down with `down -v`. Finding: a `redirect()` in a streamed
Next.js page answers **200** with the redirect in the HTML (meta refresh plus a `NEXT_REDIRECT;replace;…;307` digest),
not a 3xx, so the job asserts the redirect target and the absence of signed-in content rather than a status code.
Not a production image; TLS and a real reverse proxy stay UNTESTED.

**Item 8: the legacy e2e suite (35) on Firefox and WebKit.** `scripts/e2e.mjs` takes `E2E_BROWSER`; a matrix job
`e2e-xbrowser` (one job per browser, its own database) runs the full legacy suite and then the e2e-m10 core subset on a
fresh seed. It replaces the cross-browser step in the `test` job, whose Firefox+WebKit install hung for 20+ minutes in run
52884719750 (cancelled); each job installs one browser with a bounded, once-retried install. Playwright's WebKit on Linux
is **not Safari**: a WebKit pass says nothing about Safari on macOS or iOS, which stays UNTESTED. Real failures found and
fixed:
- `postJSON` let a fetch that never got an answer throw, so a save cancelled by navigation (or a dropped connection)
  became an uncaught exception (Firefox "NetworkError when attempting to fetch resource", WebKit "TypeError: Load
  failed"). It now returns a failed save with the usual message.
- Question focus: the runner focused the `<legend>`; Firefox did not leave focus on it (run 52889131548, Keyboard only).
  Focus now goes to a `tabindex=-1` span with the prompt inside the legend, in every browser.
- Test races Chromium tolerated: a `goto` right after a client navigation or an ActionButton's `router.refresh()`
  aborted it, and Next's hard-navigation fallback then interrupted the `goto` (Navigation, S6). Full navigations in the
  suite now wait for in-flight requests first and for hydration after (`html[data-hydrated]`, set by the shell), because
  WebKit hydrates later and a click before hydration is a native form submit (Proposal lifecycle, Workflow migration).
- Browser-specific allowance (WebKit only, the exact message only, identical to e2e-m10's): a Next.js RSC prefetch
  cancelled by navigation is reported by WebKit as an uncaught "… due to access control checks." error. Counted and
  listed in `test-results/e2e-webkit-console.json`, never dropped silently.
- **WebKit crash (was open; now worked around, Partial).** `Runner controls` crashed the WebKit page process ("Page crashed") on the first
  full navigation to the journey page after the discovery runner was reloaded, in five runs (52889131548, 52890430573, 52892506323,
  52893907044, 52896113911). Closed out in the M11 closeout below.
- Per browser (run 52893907044): Firefox job 163752462912 legacy e2e **35/35**, e2e-m10 core **9/9**, console 0 errors;
  WebKit job 163752462805 legacy e2e **34/35** (the crash above), e2e-m10 core **9/9**, console 2 expected 4xx lines, 0
  documented prefetch aborts, 0 other.

**Item 9: decision register.** `docs/DECISION-REGISTER.md` now groups all 24 decisions (18 from M10, DR-M11-1..6) into
four tiers (blocking prototype completion; blocking real customer use; blocking production deployment; optional
future), each with its owner (Mark), Proposal and a status label (Confirmed / Proposal / Requires Mark), and opens with a
one-page "Decisions for Mark" covering tiers 1–3 only. DR-P2's earlier suggested retention periods were removed: they
were invented; the periods are the DPO's to set.

**Item 10: matrix, nits, freeze.** `docs/COVERAGE-MATRIX.md` and `docs/REQUIREMENTS-CHECKLIST.md` carry M11 rows (Done only
with a run id) and an UNTESTED list: real Keycloak, real reverse proxy/TLS, real email, real Safari and devices, screen
reader, file uploads. UI nits: the conversation no longer adds a "Saved: …" bubble under the answer it just showed; the
stray red toast behind the admin success toast was the real, expected error toast from the preceding invalid-save test
(Sonner keeps error toasts until closed), so e2e-admin now closes it (and checks it is that error) before the valid save;
the outcome meter's "Target" label sits under the target mark when the result is beyond target; the history rail keeps
the time on its line; on phones the first ghost action of a rule card lines up with the labels above it.

**CI (run 52893907044 on `2fe656e`, pull_request): 8 of 9 jobs succeeded; not a fully green run.** test 163752462312:
unit 73/73, contract 27/27, guard 5/5, migrations 2 Payload + 7 portal recorded, DB as `portal_app` 44/44 (26 + 8 + 10),
headers/CSP 174 passed 0 failed, production `/auth/dev` 404/404 with no persona markup, e2e Chromium 35/35 (axe 68
pages), e2e-m10 Chromium full 14/14, e2e-m11 Chromium 16/16, e2e-faults 3/3. e2e-admin 163752463002: 16/16, self-hosted
Monaco loader 200. compose-smoke 163752462822: success (statuses above). e2e-xbrowser (firefox) 163752462912: success;
e2e-xbrowser (webkit) 163752462805: failure (34/35). migration-snapshot, static-analysis, dependencies and secrets-scan
succeeded. At the time PR #2 stayed a draft; the fully green run came later (53049168612, M11 closeout). Nothing was merged or deployed.

**UNTESTED at the freeze:** real Keycloak sign-in; a real reverse proxy/TLS in front of the app; real email delivery;
real Safari and real devices (Playwright WebKit on Linux is not Safari); a screen reader; file uploads.

### M11 closeout (31 Dec 2026, evening)

**WebKit crash.** Three more attempts were authorised; one was needed.
- Evidence first: Playwright 1.56.1 ships WebKit 26.0 build 2215, which has a known page-process crash on a navigation after
  `page.reload()` (microsoft/playwright#37766; the pushState variant is #43949), fixed upstream in WebKit/WebKit#53102 and
  shipped from Playwright **1.57.0**. There is no 1.56.x patch with the fix, and the stack is pinned, so no upgrade.
- Fix (dd9309b, test harness only, WebKit only): in `Runner controls` the reload step is a `goto` of the same URL, which is also a
  full document load from the server; every assertion after it still runs. Chromium and Firefox keep `page.reload()`. The suite
  records it in `partial` and prints `PARTIAL … 1`; it is listed as **Partial** ("real reload on WebKit"), never as a pass of
  reload. No product code changed for it.
- Hypothesis "cross-document view transitions (`@view-transition { navigation: auto }` in portal.css) crash WebKit": **partly
  supported, intermittent**. `scripts/webkit-crash-repro.mjs` (non-gating diagnostic in the WebKit job, JSON in the `evidence-webkit` artifact)
  ran 8 isolated variants twice each in run 53045658448 (static page and the app; pushState / replaceState / none; view
  transitions on / forced off; reload / goto-self): **0 of 16 crashed**. Run 53049168612 added variants I–K, the
  suite's own flow (Next client navigation to `/discover`, one answer saved, then reload or goto-self, then the journey page):
  the only crashes were **variant C, a static page with `@view-transition` + pushState + reload + goto: 2 of 2** (it was 0 of 2
  in the earlier run). The same sequence without view transitions (A), with view transitions but no pushState (D) and with
  goto-self instead of reload (G, K) did not crash. Variants A, E, F, I and J hit 20 s goto timeouts instead (not crashes, not
  counted). Reading: the crash needs view transitions + a pushState entry + `page.reload()` in Playwright's Linux WebKit 26 build,
  and it is intermittent. It is a test-browser defect, not a portal defect (cross-document view transitions are a standard web feature
  that real browsers handle), and there is no CSS feature query that singles out that build, so portal.css
  was left unchanged and the WebKit-only reload workaround stays (Partial).

**Review of the m11 diff against main (security, dead code, test ids, accessibility, public-doc confidentiality).**
- RLS/authz: 006 and 007 enable and force RLS on all four new tables; `portal_app` gets SELECT/INSERT and only
  `UPDATE (status, updated_at)` on assigned actions; SECURITY DEFINER functions pin `search_path`; the reviewer check answers
  only about the acting principal; triggers enforce author/reviewer = acting principal, no self-verification, assignee-only
  moves, append-only history. Routes go through the shared `handler` (Origin + content type, size cap, validator). The demo
  `/track` checks Origin, is off in production and never reads the portal session. No finding.
- CSP: the only change is `worker-src 'self' blob:` on the admin policy (self-hosted Monaco); no CDN; headers-check 174/0. No finding.
- Secrets: compose secrets are required `${VAR:?}` values with no defaults (checked by compose-smoke); gitleaks clean. No finding.
- Dead code / WIP: no debug logging, `debugger`, `.only` or leftover diagnostics in `src/`. Fixed: e2e-m11 waited a fixed 300 ms
  for consent withdrawal; it now waits for the withdrawal's `/track` answer (204) (e5d7b09).
- Test ids: the duplicate id/test-id crawler ran on 68 page states in all three engines with 0 duplicates. No finding.
- Accessibility: axe (wcag2a/2aa/21aa) 0 violations on 68 page states per engine, labelled inputs in the new components. Not
  fixed (minor, noted): in the conversation, an error note has `role="alert"` inside the `aria-live="polite"` log, so a screen
  reader may announce it twice; screen reader testing is UNTESTED anyway.
- CI robustness: in run 53047524854 the WebKit job never ran a test: the bounded browser install timed out on a slow apt
  mirror and its retry failed at once on the dpkg lock still held by the first attempt's `apt-get` (`timeout` stops `npx`, not
  its root child). The retry now waits (bounded) for the lock and runs `dpkg --configure -a` first; the step bound is 25 min.
  That run is not counted for anything.
- Confidentiality: the diff adds no email address other than `ezra.quinn@example.test`, no internal host, no private repository
  name and no transcript text. Fixed: `docs/REQUIREMENTS-CHECKLIST.md` said run 52893907044 had "all jobs green"; it had 8 of 9.
  Noted, not changed: the decision owner is named by first name ("Requires Mark") throughout the docs, as on `main` since M0.

**Final CI (run 53049168612 on `4c4bff3`, pull_request): all nine jobs succeeded.**
| Job | Id | Result |
|---|---|---|
| test | 164267043869 | typecheck ok; unit 73/73; contract 27/27; guard 5/5; migrations 2 Payload + 7 portal; DB as `portal_app` 44/44 (db 26/26, db-m10 8/8, db-m11 10/10); bundle scan 89 files clean; headers/CSP 174 passed 0 failed; production `/auth/dev` 404/404, persona markup 0; e2e Chromium 35/35 (axe 68 pages, id/test-id 68); e2e-m10 Chromium full 14/14; e2e-m11 Chromium 16/16; e2e-faults 3/3 |
| e2e-admin | 164267044076 | Payload admin UI, Chromium, 16/16 |
| compose-smoke | 164267044175 | build, both health checks, migrations 7/7 + seed in the container, route checks, torn down |
| e2e-xbrowser (firefox) | 164267044562 | legacy e2e 35/35 (axe 68), e2e-m10 core 9/9 |
| e2e-xbrowser (webkit) | 164267044358 | legacy e2e 35/35 (axe 68) with **1 PARTIAL** step (reload as goto, above), e2e-m10 core 9/9; repro diagnostic as above |
| migration-snapshot | 164267044284 | Payload schema snapshot current |
| static-analysis | 164267044403 | Semgrep: 146 rules, 170 files, 0 findings |
| dependencies | 164267044251 | npm audit (production): critical 0, high 0, moderate 5 (accepted in `scripts/audit-check.mjs`, ADR-0003) |
| secrets-scan | 164267044300 | gitleaks 8.30.1: no leaks found |


**UNTESTED at the close:** real Keycloak sign-in; a real reverse proxy/TLS in front of the app; real email delivery; real
Safari and real devices (Playwright WebKit on Linux is not Safari); a screen reader; file uploads. **Partial:** the WebKit
reload step above; `__Host-` cookies (no https); routing and due dates of assigned actions are demonstration values.

### M11 security hardening pass (31 Dec 2026 – 1 Jan 2027)
Threat model [`SECURITY.md`](SECURITY.md), findings [`SECURITY-REVIEW.md`](SECURITY-REVIEW.md), ASVS 5.0 L1/L2 mapping
[`ASVS-L2.md`](ASVS-L2.md).
- Findings fixed with tests: F10 High (Payload collection access dropped by a spread), F1 High (first-user registration),
  F11 High (Payload admin cookie honoured from any Origin), F2–F6 Medium, F7–F9 Low, T1 authz-matrix test gap.
- F7 (`style-src-elem` nonce) holds in all three engines: the new e2e `CSP: no securitypolicyviolation … when no screenshot is
  taken` passes in Chromium, Firefox and WebKit. WebKit logs "Refused to apply a stylesheet" only for the `<style>` Playwright's
  screenshotter injects; that exact line is counted separately only inside a screenshot window, anything else still fails.
- New gates: authz matrix (983 checks incl. 653 cross-org IDOR probes), full-tree `npm audit --audit-level=high`, exact-pin
  supply-chain check (139), CycloneDX SBOM (478 components), project Semgrep rules (151).
- **Final CI: run 53061316207 on `03808ff`, all nine jobs green** (per-job counts in SECURITY-REVIEW §4).
- **UNTESTED / Requires Mark:** Keycloak audience mapper (needed for F5) and MFA, TLS, WAF / edge limits, KMS / secret
  manager, a real reverse proxy, real Safari, penetration test, log pipeline. **Partial:** server-side session revocation on
  sign-out (a copied session cookie stays valid until it expires; SECURITY-REVIEW §3, ASVS 7.4.1).

## M12: Decepticon-method red-team review, server-side sessions, journey templates: complete in CI (run 53084018266); Decepticon tool run Requires Mark
Branch `m12`, draft PR #3 (depends on PR #2). Findings and evidence: [`SECURITY-REVIEW.md`](SECURITY-REVIEW.md) §5.

**Red-team review (Decepticon playbooks applied by hand).** Each candidate got a test first; run `53079817734` on `5d7e117`
(tests only) failed 9 of 14 M12 tests for the right reason (unit-m12 2, db-m12 7), with every earlier suite green. Then:
- F12 Medium: completing discovery locked the journey row and refuses a journey past the editable stages (409).
- F13 Medium: outcome verify / return need the version reviewed; stale → 409, missing → 422; the UI sends it.
- F14 Medium: one live proposal per journey (`proposals_one_live` + journey lock; 4 concurrent drafts made 4 before).
- F15 Low: `Object.hasOwn` in the strict validator. F16 Low: interaction dedupe by unique index (8 concurrent made 2).
- H1 (hardening): `content-variants.href` accepts a portal path only.
- Ruled out with counterevidence: SQLi, command/code execution, SSRF, open redirect, XSS/SSTI, deserialisation.

**Server-side session revocation** (the M11 residual, ASVS 7.4.1 now Done): migration 008 `portal.sessions` (forced RLS,
no grants to `portal_app`), `open_session`, `revoke_session`, 2-argument `resolve_principal`; the cookie carries the
session id; sign-out revokes it and **Sign out everywhere** revokes every session of the person. Sign-in now needs the
database (fails closed with 503); e2e-faults signs in before it stops the database (`--prepare`) and checks that.

**Journey templates:** the generated Payload migration (artifact of run 53079131728) is committed with its snapshot;
`standard` is seeded with the labels the portal showed before; the stage tracker shows the objective's template (labels,
the current stage's explanation and owner); e2e-admin creates a template in the admin (an incomplete one is refused),
publishes it, and the customer's new journey shows it with no code change; a draft edit is not live.

**Chat:** the error note inside the live log lost its nested `role="alert"` (it was announced twice).

**Harness fixes:** db-test fixtures get a journey per fixture proposal (the new one-live-proposal index); the legacy e2e
S6 waits for the Check-reminders refresh before navigating (Firefox aborted both, run 53081913538).

**CI:** run 53084018266 on `1b93a3c`, all nine jobs green (per-job counts in SECURITY-REVIEW §5.4).

**Not done / Requires Mark:** the Decepticon tool run (`decepticon.yml`: not yet run: needs a repo secret from Ram;
upstream removed the action after 8d4f4f6; never counted as a pass); Keycloak end-session on portal sign-out; an idle
timeout and a session list; a real screen-reader pass. M12 e2e runs in Chromium only (Firefox and WebKit run the legacy
and M10 core suites).
