# Milestone reports

Rule (prompt §22, docs/adr/0004): a test counts as passed only if it actually ran.
- **Local** means the build sandbox. The sandbox (~1.8 GB RAM) cannot run `npm ci`, `next build` or e2e; those run only in CI.
- **CI** means GitHub Actions, workflow `ci.yml`. Final green run: **52810235854** on commit `89311ff` (30 Dec 2026, ~18:10 GMT): `secrets-scan` success, `dependencies` success, `static-analysis` success, `test` success.

| Suite | Where | Result |
|---|---|---|
| Typecheck (`tsc --noEmit`) | CI 52810235854 / test | pass |
| Unit (`scripts/unit-test.ts`) | CI 52810235854 / test | **35 pass, 0 fail** (35th: rate-limit key ignores forwarding headers unless `PORTAL_TRUSTED_PROXY=enabled`) |
| Guard (`scripts/guard-test.ts`) | CI 52810235854 / test | **5 pass, 0 fail** |
| Migrations verified + seed (run twice; immutability trigger re-enabled) | CI 52810235854 / test | pass |
| DB/integration as `portal_app` (`scripts/db-test.ts`) | CI 52810235854 / test | **24 pass, 0 fail** |
| Production-profile build + client bundle scan | CI 52810235854 / test | build ok; **84 files clean** |
| Production build serves no persona sign-in | CI 52810235854 / test | POST /auth/dev json **404**, form **404**; persona markup on /sign-in **0** |
| E2E (`scripts/e2e.mjs`) | CI 52810235854 / test | **29 pass, 0 fail**; axe on **68** page states, **0 violations of any impact**; id/test-id crawler on **68** page states, 0 duplicates, 0 missing critical ids |
| E2E faults, database stopped (`scripts/e2e-faults.mjs`) | CI 52810235854 / test | **3 pass, 0 fail** (desktop, tablet, mobile) |
| npm audit gate (`scripts/audit-check.mjs`) | CI 52810235854 / dependencies | pass |
| gitleaks 8.30.1 | CI 52810235854 / secrets-scan | pass |
| Semgrep 1.183.0 (typescript, nextjs, owasp-top-ten, nodejs, secrets) | CI 52810235854 / static-analysis | pass |

Screenshots: the `evidence` artifact of run 52810235854 (62 PNGs), committed to `docs/screenshots/`.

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

## M1: Portal foundation: implemented; server side verified locally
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

## M2: Experience configuration: implemented; verified locally
**Implemented:**
- 8 Payload collections: objectives, question sets (key@version), pathways, rules (drafts plus a `ruleVersion` incremented on publish), content variants, engagement templates, packages (fictional locked) and users.
- Payload migration `20261230_133514_init`.
- Idempotent fictional seed for all 8 scenarios.

**Tests run:** migration verified; seed completed; DB test "rule versioning" passed.

**Confidence and known limits:**
- Payload admin UI rendering is not verified (build blocked).
- Ontology references are placeholders.
- There is no separate journey-template collection: a key on the objective plus `pathways` covers it (documented).

## M3: Adaptive discovery: implemented; engine and persistence verified locally
**Implemented:**
- Pure engine (conditions, visibility, branching, validation, navigation, progress, summary).
- Server re-validation against the current branch; answer, revision and event in one transaction; answers lock in review.
- Client runner with stepper, autosave state, back, jump-to-revise, unknown/NA and inline errors.

**Tests run:**
- Unit: 9 branching/navigation/summary tests and 5 validation tests.
- DB: "answers saved with revisions", "validation failure stores nothing", "transaction rollback", "Skilljar rule logs id + version".

**Confidence and known limits:** high for the logic. The browser runner is **not yet exercised** (E2E blocked).

## M4: Personalisation: implemented; engine verified locally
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

## M5: Recommendations and commercial workflow: implemented; verified locally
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

## M6: Customer workspace: implemented; server logic verified locally
**Implemented:**
- Overview: next action, content placement, objectives, proposals, milestones with delay detection, outcomes, activity, pilot metrics.
- Journey tabs; messages; account preferences.
- Milestone delay → consultant notification (dedupe); outcome evidence.
- Reminder sweep with an email preview adapter and consent check.

**Tests run:** DB "dedupe", "reminder sweep previews once and only for an opted-in contact", "pilot metrics from timestamps"; unit outcome maths.

**Confidence and known limits:**
- Pages have not been rendered (build blocked).
- The on-track threshold (≥50 % of span) is a placeholder (Requires Mark).

## M7: Integration readiness: implemented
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
- HTTP security headers / CSP over the wire: no CI step checks them yet.
- A manual screen-reader pass (VoiceOver/NVDA): axe and keyboard checks are automated only.
- Real browsers other than Playwright Chromium (Safari, Firefox, real phones).
- Email delivery: preview adapter only, by design.
