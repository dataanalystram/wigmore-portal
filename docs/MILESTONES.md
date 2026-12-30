# Milestone reports

Rule (prompt §22, docs/adr/0004): a test counts as passed only if it actually ran.
- **Local** means the build sandbox (Node 22.24.0, Debian Postgres; the version is recorded in docs/evidence/local-2026-12-30-env.txt).
- **CI** means GitHub Actions. CI has not run any job yet: the account's Actions billing blocks job start (run 52776194721). **Requires Ram.**

Raw outputs are in `docs/evidence/`.

| Suite | Command | Where | Result |
|---|---|---|---|
| Typecheck | `npx tsc --noEmit` | local, 30 Dec ~15:31 GMT | 0 errors (after excluding src/migrations, as the site does) |
| Unit | `npx tsx --test scripts/unit-test.ts` | local | **34 pass, 0 fail** (local-2026-12-30-unit.txt) |
| Guard | `npx tsx --test scripts/guard-test.ts` | local | **5 pass, 0 fail** (local-2026-12-30-guard.txt) |
| Migrations | `bash ci/migrate-verified.sh` | local, empty DB | 1 Payload + 3 portal migrations recorded; `portal_app` non-privileged; RLS forced on every portal table (local-2026-12-30-migrate.txt) |
| Seed | `npx tsx src/seed/seed.ts` | local | completed (local-2026-12-30-seed.txt) |
| DB/integration as `portal_app` | `npx tsx --test --test-concurrency=1 scripts/db-test.ts` | local | **24 pass, 0 fail** (local-2026-12-30-db.txt) |
| Production build, bundle scan, persona 404 | CI steps | **not run** | `next build` was killed by the kernel for memory (exit 137) in the shared sandbox, both Turbopack and webpack attempts |
| E2E (8 scenarios plus negatives), axe, breakpoints, reduced motion, id crawler, screenshots | `node scripts/e2e.mjs` | **not run** | Needs a running build (see above) |
| npm audit gate, gitleaks, Semgrep | CI jobs | **not run** | Blocked with CI. Locally, the sandbox root disk was at 100 % from other workloads |

---

## M0: Understand and design: complete
**Implemented:**
- `docs/M0-CHECKPOINT.md`: research, reuse assessment, experience design (Mermaid), architecture, ERD, access matrix, threat model, plan, assumptions, and deviations from the V3 board (D1–D10, aligned with all 18 board tabs).
- `docs/DECISIONS.md` (ADR-001 to ADR-010) and `docs/adr/0001–0004` (research-backed, with URLs).

**Reused:** site stack, tokens, roles helper, identifiers convention, uuidv7, Wigmore ID pattern, logRedact, rate limiter, trust fingerprints, CI conventions.

**Tests:** none (documentation).

**Confidence and known limits:**
- High for the reuse assessment, which comes from reading the code at 7247d7d.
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

## M8: Validation: partially complete (blocked)
**Done:** unit, guard and DB suites (above).

**Blocked:**
- Production build: OOM in the shared sandbox, whose root filesystem is RAM-backed and was 87–100 % full from other workloads.
- GitHub Actions: billing.

**Not run as a result:** E2E, axe, breakpoints, reduced motion, id crawler, header check, bundle scan, screenshots.

All of these are scripted (`scripts/e2e.mjs`, `.github/workflows/ci.yml`) and run with one command once either blocker clears.
