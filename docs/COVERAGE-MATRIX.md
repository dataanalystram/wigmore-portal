# Coverage matrix (M10, with M11 and M12 rows)

One row per requirement: the ten M10 requirements with their sub-points (R1–R10), then the personalisation and
engagement items from the master spec and the workshop (W1–W12). All evidence is from GitHub Actions on this repository;
nothing below is claimed from a local run. Final green run: **52858060005** on commit `47a058e` (branch `m10`, PR #1); the `main` run after
the merge is recorded as the M10 baseline in `docs/MILESTONES.md`. Jobs: `secrets-scan` (gitleaks), `dependencies` (npm audit gate),
`static-analysis` (Semgrep), `migration-snapshot` (Payload schema drift), `test` (typecheck, unit, contract, guard,
migrations, DB as `portal_app`, production build, bundle scan, headers/CSP, e2e Chromium, e2e-m10 Chromium full,
e2e-faults, e2e-m10 Firefox and WebKit core).

Test suites and where their names come from: **unit** `scripts/unit-test.ts` + `scripts/unit-m10-test.ts` (56/56);
**contract** `scripts/contract-test.ts` (27/27); **guard** `scripts/guard-test.ts` (5/5); **DB**
`scripts/db-test.ts` + `scripts/db-m10-test.ts` as `portal_app` (32/32 (25 + 7)); **headers** `scripts/security/headers-check.mjs`
(174/174); **e2e** `scripts/e2e.mjs` Chromium (35/35); **m10** `scripts/e2e-m10.mjs` (Chromium full 14/14, Firefox core
9/9, WebKit core 9/9); **faults** `scripts/e2e-faults.mjs` (3/3). "core" marks an e2e-m10 test that also runs
in Firefox and WebKit.

**M11 final (31 Dec 2026):** run **53049168612** on commit `4c4bff3` (branch `m11`, PR #2), **all 9 jobs succeeded**: `test` 164267043869 success, `e2e-admin` 164267044076 success, `compose-smoke` 164267044175 success, `e2e-xbrowser (firefox)` 164267044562 success, `e2e-xbrowser (webkit)` 164267044358 success, `migration-snapshot` 164267044284 success, `static-analysis` 164267044403 success, `dependencies` 164267044251 success, `secrets-scan` 164267044300 success. Earlier M11 runs: 52893907044 (8 of 9; WebKit page crash) and 53045658448 (first fully green run). M11 rows are in the M11 section below; rows R1.11, R7.5, R8.3, R8.4, W6 and W10 carry M11 evidence. A row is Done only with a CI run id; a browser-specific workaround keeps its row Partial.

Final status values: **Done with CI evidence**, **Partial**, **Simulated by design**, **Requires Mark**, **Untested**.

## Counts

| Final status | Rows |
|---|---|
| Done with CI evidence | 92 |
| Partial | 3 |
| Simulated by design | 7 |
| Requires Mark | 6 |
| Untested | 7 |
| **Total** | **115** |

(M12 added 11 rows: 10 Done with CI evidence, 1 Requires Mark, the Decepticon tool run.)

## R1 Personalisation configuration

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence (run / job / test) | Missing | Changes made (M10) | Final status |
|---|---|---|---|---|---|---|---|
| R1.1 | Administrators configure personalisation through Payload without code | Payload collections `personalization-rules`, `engagement-templates`, `content-variants` with field validators; drafts and versions on | `src/collections/config.ts`; `/admin` | 52858060005 `test`: unit `payload validators: every M10 rule and in-app template is valid configuration`, `… malformed frequency, eligibility, steps and CTA links are refused`; e2e S8 `Admin: simulate draft rule … → publish → customer sees it` | — | M10 added placement, frequency, in-app kinds, steps, CTA (migration `20261230_220000_m10_engagement` + snapshot) | Done with CI evidence |
| R1.2 | Triggers | `trigger` select: portal_visit, objective_selected, answer_saved, assessment_incomplete, discovery_completed, proposal_submitted, proposal_approved, milestone_delayed, outcome_recorded, help_requested | `src/engine/decision.ts` `TRIGGERS` | unit `decide: returning customer gets resume …`; DB `answers: the Skilljar answer triggers the configured rule`; e2e S2, S4; m10 `Multichannel …` (help_requested) | — | `help_requested` added | Done with CI evidence |
| R1.3 | Audiences and eligibility | `eligibility` JSON: roles, stages, orgKinds, consent, drafts, dates | `src/engine/decision.ts`, `conditions.ts` | unit `eligibility: drafts, disabled, dates, audience, frequency cap`; m10 `Rule preview …` (core) shows `audience: role not targeted` | — | consent gate (`eligibility.consent`) | Done with CI evidence |
| R1.4 | Conditions | `conditions` JSON (all / any / not / ctx), unknown operators fail closed | `src/engine/conditions.ts` | unit `conditions: all/any/not, ctx, unknown ops fail closed`, `preview: every leaf condition is explained with the value it saw` | — | condition-by-condition explanation | Done with CI evidence |
| R1.5 | Priority | Numeric priority, then specificity, then ruleId | rule console priority field | unit `ranking: priority, then specificity, then ruleId (deterministic)`; e2e S8 (priority saved as draft) | — | — | Done with CI evidence |
| R1.6 | Actions and placement | `action` JSON (allowed types only) + `placement`: next_action, content, banner, tooltip, checklist, card, notification | `src/engine/experience.ts`, `src/components/Engagement.tsx` | unit `placement: explicit placement wins; legacy rules derive …`; m10 `Engagement …` (core) | — | placement field and slots | Done with CI evidence |
| R1.7 | Fallback | `fallback` JSON; neutral default when nothing applies | `decide()` | unit `decide: fallback when conditions unmet; neutral default when nothing applies`; contract `decisioning guard: a forbidden action or unknown rule from an adapter becomes the neutral default` | — | — | Done with CI evidence |
| R1.8 | Publication status and versioning | Payload drafts; `ruleVersion` increments on publish; disable/enable; roll back = previous version restored as a new version; decisions log rule id + version | `/internal/rules`, `src/portal/rulesAdmin.ts` | DB `rule versioning: publishing increments ruleVersion; drafts keep the published number`; e2e S8, `Rule console: disable → Disabled and rule stops selecting; enable restores …` | — | — | Done with CI evidence |
| R1.9 | Frequency controls | `frequency` JSON: cap per window, cooldown, max impressions, suppress after dismiss; a capped rule falls through | `src/engine/decision.ts` | unit `frequency:` ×4; m10 `Engagement: … dismissal suppresses` (core), `Rule preview: … a dismissed banner is suppressed` (core) | — | frequency model added | Done with CI evidence |
| R1.10 | Preview / simulation explaining why a rule matches or not | Simulator on synthetic context: every rule's eligibility gates and leaf conditions with the value seen; drafts optional | `src/components/RuleConsole.tsx`; screenshot `rule-preview-reasons` | m10 `Rule preview: consented interest matches with every condition shown; without consent … refused with the consent reason; a dismissed banner is suppressed` (Chromium, Firefox, WebKit); unit `preview:` ×2 | — | explanation per condition; preview names the rule (round 1) | Done with CI evidence |
| R1.11 | Reuse Payload functionality | Payload drafts, versions, access, admin UI; the portal console only adds simulate, priority-as-draft, publish, disable, roll back | `/admin`, `/internal/rules` | 53049168612 `e2e-admin` 16/16 (first green 52882615514): objective, question set with a branch, journey template, engagement template and rule configured in the Payload admin UI and live in the portal with no code change | — | M11 item 5 | Done with CI evidence |
| R1.12 | Effective dates and owner (spec rule attributes) | `effectiveFrom`, `effectiveTo`, `owner` fields | `src/collections/config.ts` | unit `eligibility: drafts, disabled, dates, audience, frequency cap` | — | — | Done with CI evidence |

## R2 Personalised experiences

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R2.1 | Prospects, customers, AEs, consultants, partners, approvers get meaningfully different experiences | Persona experience: modules, order, headline, lead, recommended card, next action per persona from authorised facts | `src/engine/experience.ts`; screenshots `persona-*` | unit `persona experience: six personas get six different module sets …`; m10 `Personas: … each get their own modules, emphasis, content and actions` (Chromium, Firefox, WebKit: six distinct module sets, leads and recommendations) | — | M10 | Done with CI evidence |
| R2.2 | Relevant content and recommendations | Content variants and cards selected by rules per persona and objective | `content-variants`, `card-*` rules | e2e S2 (Skilljar rule content), S5 (AE catalogue), S8 (retention example); m10 `Personas …` | — | AE catalogue stub card removed (round 2) | Done with CI evidence |
| R2.3 | Actions | Next action per persona (approve, assist, continue, accept, record outcome) | `NextAction` | e2e S1, S4, Workflow ×4; m10 `Personas …` | — | — | Done with CI evidence |
| R2.4 | Journey stages | Focus stages per persona first, explained | workspace journey list | unit `persona experience: emphasised stages first …`; m10 `Personas: journey-stage emphasis …` (Chromium) | — | Focus tag shown only when it distinguishes rows (round 2) | Done with CI evidence |
| R2.5 | Workspace personalisation beyond permissions and navigation | Modules reorder and drop when the facts say they are empty | `src/app/(portal)/workspace/page.tsx` | unit `persona experience: authorised facts reorder and drop modules (no empty chrome)` | — | — | Done with CI evidence |
| R2.6 | Based on authorised context only | Decisions are made after authorisation; RLS underneath | `decide()`, `db/portal/*.sql` | unit `decide: unauthorised context returns no decision`; DB `rls:` ×7; e2e `Access matrix` ×2 | — | — | Done with CI evidence |

## R3 Website personalisation

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R3.1 | Review the website's event architecture and cookie preferences | Read in the website code: `/track`, event names, `wig_consent` categories and rules | `docs/WEBSITE-PERSONALISATION.md` §1 | unit `consent mirror: same cookie format and rules as the website` | — | document | Done with CI evidence |
| R3.2 | Permitted behavioural events influence the portal | `POST /portal-api/track` (same contract as the site), stored as `web:*` journey events; consent-gated rules | `src/portal/engagement.ts`, `src/lib/consent.ts` | DB `website events: without performance consent nothing is stored or used; with it …`; m10 `Website personalisation: with no consent nothing behavioural is collected or used; with performance consent the same visit changes the overview; withdrawing stops it` (Chromium, Firefox, WebKit) | — | M10 | Done with CI evidence |
| R3.3 | Objective selection influences the experience | Explore pages send `page_view` with `objective_<key>`; `recentAssets` drives `web-migration-interest` | as above; screenshot `website-consented-card` | same m10 test | — | — | Done with CI evidence |
| R3.4 | Returning visits | `returningVisit` from consented page views | `banner-returning-customer` | m10 `Website personalisation: returning visit + existing customer + consent shows the welcome-back banner` (core) | — | — | Done with CI evidence |
| R3.5 | Existing customer context | `existingCustomer` from the authorised organisation | same rule | same m10 test | — | — | Done with CI evidence |
| R3.6 | Influence the website itself (public pages) | Not built: the website repository stays untouched; the portal mirrors its consent and events | — | — | Website-side personalisation needs a change in the website and a shared consent decision (DR-P1, DR-P3) | — | Requires Mark |
| R3.7 | No separate CDP; website repository untouched | Existing `journey_events` table, no browser identifier, no new service | — | DB test above stores in `portal.journey_events` | — | — | Done with CI evidence |
| R3.8 | Retention and purge of behavioural events | Withdrawal stops collection and use; no purge job | — | — | Retention periods and purge (DR-P2) | — | Requires Mark |

## R4 In-app engagement

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R4.1 | Contextual tooltips | Toggletip anchored to a module, Enter/Space/Escape, focus returns, Done records completion | `Engagement.tsx`; screenshot `engagement-tooltip-open` | m10 `Engagement: readiness checklist, toggletip (keyboard, Escape) and card dismissal by keyboard …` (Chromium, Firefox, WebKit) | — | M10 | Done with CI evidence |
| R4.2 | Banners | Returning-customer and stage banners, dismissible | screenshot `engagement-banner-returning` | m10 `Website personalisation: returning visit …` (core) | — | M10 | Done with CI evidence |
| R4.3 | Readiness checklists | Steps defined in Payload with done-conditions, progress bar | screenshot `engagement-checklist-card` | m10 `Engagement: readiness checklist …` (four steps from Payload, progressbar) | — | M10 | Done with CI evidence |
| R4.4 | Notifications | Status-region notification, dismiss by keyboard | screenshot `engagement-notification-nba` | m10 `Engagement: notification and next-best-action card …` (core) | — | M10 | Done with CI evidence |
| R4.5 | Recommended content | Content variants and `card` placement | screenshot `persona-priya` | e2e S2, S8; m10 `Personas …` | — | — | Done with CI evidence |
| R4.6 | Next-best-action cards | `card-*` rules with CTA; click recorded | screenshot `engagement-notification-nba` | m10 `Engagement: notification and next-best-action card: CTA click recorded as an interaction …` (core); DB-m10 `engagement: …` ×3 | — | M10 | Done with CI evidence |
| R4.7 | Configurable in Payload and reusable across journeys | `engagement-templates.kind`, one `Engagement` component for every persona and journey | `src/collections/config.ts` | unit `payload validators …` ×2; DB `engagement: each persona overview selects in-app engagements by rule and records one impression …` | — | M10 | Done with CI evidence |

## R5 Multichannel engagement

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R5.1 | Portal, in-app, internal notification and email-preview delivery | Channel policy fans one event out per channel | `src/engine/channels.ts`; screenshots `multichannel-*` | unit `multichannel:` ×5; DB-m10 `multichannel:` ×3 | — | in-app channel, policy | Done with CI evidence |
| R5.2 | One customer event produces an engagement through an eligible channel | "Ask a consultant for help" → portal message + in-app notice to the customer, internal notice to the delegated consultant | journey page `request-help` | m10 `Multichannel: a customer help request reaches the customer (portal + in-app), the delegated consultant (internal) …` (core) | — | M10 | Done with CI evidence |
| R5.3 | Consent and preference boundaries | Email needs the service-email preference; marketing needs marketing consent | `channels.ts` | unit `multichannel: … email is suppressed without the service-email preference`, `marketing email needs explicit marketing consent …`; m10 `Multichannel: with the service-email preference on, the help email is a preview only` | — | — | Done with CI evidence |
| R5.4 | Authorisation | Partner, approver and other tenants refused | help route | DB-m10 `multichannel: authorisation …`; m10 `Multichannel …` (403 / 404) | — | — | Done with CI evidence |
| R5.5 | Suppression, duplicate prevention, frequency | Dedupe key per event, journey, rule, template, channel, recipient, period; suppressed keys never block later | `engagements` dedupe | unit `multichannel: dedupe keys …`, `… suppression and frequency cap are recorded with reasons`; DB `engagements: duplicate notifications are prevented by the dedupe key`; m10 `Multichannel …` (repeat deduped) | — | template in the dedupe key (17fa276) | Done with CI evidence |
| R5.6 | No real email, no paid services | Preview-only email adapter (Payload and portal) | `src/lib/emailPreview.ts` | DB `engagements: reminder sweep previews email only for an opted-in contact …`; unit `multichannel: with the preference on, email is a preview only` | Real provider (DR-P4) | — | Simulated by design |

## R6 Personalisation evidence

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R6.1 | Trace event → rule evaluation → selection → display → interaction | Correlation id on the decision log, impressions and interaction events | `src/portal/engagement.ts` `evidence()` | m10 `Evidence: consultant traces decision → impression → interaction with rule versions and reasons …` (core) | — | M10 | Done with CI evidence |
| R6.2 | … → resulting journey outcome | Each decision row shows its journey and stage at decision time | `/internal/evidence` | same m10 test (journey column) | No attribution from an engagement to a measured outcome (no causal claim is made) | — | Partial |
| R6.3 | Admin view: reasons, rule versions, impressions, interactions, dismissals, completions | Evidence view with filters and totals; latest 50 rows | `/internal/evidence`; screenshots `evidence-view`, `bp-*-evidence` | m10 `Evidence …` (rule, engagement, trigger, outcome, days filters, reset); m10 `Responsive …` (table fits at every width) | — | outcome chips (round 1); stacked rows on tablet/mobile, filter baseline, "1 rule" (round 2); trigger/outcome/days filters now tested | Done with CI evidence |
| R6.4 | Reuse the existing event architecture and database; no analytics platform | SQL over `decision_logs`, `journey_events`, `engagements` under RLS | — | DB-m10 `engagement:` ×3 | — | — | Done with CI evidence |
| R6.5 | Tenant-safe evidence | Actor's RLS scope; admins see only their own simulations | — | m10 `Evidence … tenant-safe; customers refused` (consultant sees no other tenant, admin sees no customer organisation, customers redirected) | — | — | Done with CI evidence |

## R7 End-to-end coverage

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R7.1 | Every seeded objective × relevant persona | 8 published objectives × prospect, customer, AE, consultant start on their own question set; partner, approver, admin refused | — | m10 `Objectives × personas …` (Chromium) | Firefox/WebKit run the core subset only | — | Done with CI evidence |
| R7.2 | Buttons, forms, navigation, permissions, configuration controls, workflows work | Crawl of 17 pages × 9 personas; access matrix; workflow runs | `docs/INTERACTION-INVENTORY.md` | m10 `Interaction crawl …` (every control named, every internal link resolves); e2e `Access matrix` ×2, `Navigation …`, Workflow ×4 | — | inventory | Done with CI evidence |
| R7.3 | Identify incomplete, decorative, placeholder or nonfunctional interactions | Inventory classifies every control family | `docs/INTERACTION-INVENTORY.md` | 52858060005 `test` artifact `interactions.json` | — | **Correct** on the summary opened the saved position, not the named question: fixed (`?q=`), asserted in e2e `Runner controls …` | Done with CI evidence |
| R7.4 | Distinguish intentionally simulated integrations from missing functionality | Inventory class "simulated-by-design" (dev sign-in, email preview, reminder sweep) | same | same | — | — | Done with CI evidence |
| R7.5 | Payload admin screens | Real Payload admin | `/admin` | 53049168612 `e2e-admin` 16/16 (first green 52882615514); admin CSP with self-hosted Monaco (DR-M11-5) | — | M11 item 5 | Done with CI evidence |

## R8 Design and accessibility

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R8.1 | Visual review at desktop, tablet, mobile | Two screenshot rounds on CI artifacts | `docs/DESIGN-REVIEW.md` (M10); `docs/screenshots/m10/` | m10 `Responsive: engagement components, the evidence view and the rule preview at desktop, tablet and mobile` (no overflow, no clipped option, axe, tables fit, no repeated titles); e2e `Responsive × reduced motion` (15 screens × 3) | — | rounds 1 and 2 | Done with CI evidence |
| R8.2 | Chromium | Full suites | — | e2e 35/35, m10 Chromium 14/14, faults 3/3 | — | — | Done with CI evidence |
| R8.3 | Firefox | Playwright Firefox: the full legacy e2e suite and the e2e-m10 core subset | `.github/workflows/ci.yml` job `e2e-xbrowser (firefox)` | 53049168612 `e2e-xbrowser (firefox)`: legacy e2e 35/35, m10 core 9/9 | e2e-m10 full and e2e-m11 stay Chromium only | M11 item 8: own job per browser; fixes in MILESTONES M11 | Done with CI evidence |
| R8.4 | WebKit | Playwright WebKit on Linux (NOT Safari): the full legacy e2e suite and the e2e-m10 core subset | job `e2e-xbrowser (webkit)` | 53049168612 `e2e-xbrowser (webkit)`: legacy e2e 35/35 (one step Partial: the Runner controls reload runs as a goto of the same URL on WebKit, M11.8b), m10 core 9/9; documented WebKit prefetch aborts counted separately: 0 in this run (0 other console errors) | Real Safari (R8.7, UNTESTED); the allowance means WebKit console results are not like-for-like with Chromium | same narrowly scoped allowance in scripts/e2e.mjs as in e2e-m10 (WebKit only, that exact message only, listed in e2e-webkit-console.json) | Partial |
| R8.5 | Keyboard navigation | Skip link, focus ring, runner by keyboard, Enter/Escape on engagements, focus after dismissal | — | e2e `Keyboard only …`, `Keyboard: skip link …`; m10 `Engagement …` (core) | — | — | Done with CI evidence |
| R8.6 | Automated accessibility | axe wcag2a/2aa/21aa, serious/critical fail; duplicate test ids fail | — | e2e (68 page states), m10 (every screen it captures) | — | — | Done with CI evidence |
| R8.7 | Real Safari, real devices, screen reader | — | — | none | Manual passes | — | Untested |
| R8.8 | Professional, premium, Wigmore branding | Site tokens (#0a0a0a, #4f8cff, Inter + mono labels, hairline cards) | `src/app/(portal)/portal.css` | screenshots in `docs/screenshots/m10` from run 52855775438; same set in the artifact of run 52858060005 | — | round 2 fixes (`docs/DESIGN-REVIEW.md`) | Done with CI evidence |

## R9 Security and regression

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R9.1 | Re-run security tests | gitleaks, npm audit gate, Semgrep, client bundle scan, headers and nonce CSP | `.github/workflows/ci.yml` | 52858060005 `secrets-scan`, `dependencies`, `static-analysis` success; `test`: bundle scan OK, headers 174/174 | — | gitleaks false positive in DECISION-REGISTER reworded and its one fingerprint ignored; js-yaml 4.3.2 → 4.3.3 (GHSA-2xrw-5p2q-h55j, published 30 Dec 2026) | Done with CI evidence |
| R9.2 | Tenant isolation | RLS forced on every portal table, `portal_app` NOSUPERUSER NOBYPASSRLS | `db/portal/*.sql`, `ci/migrate-verified.sh` | DB `rls:` ×7, `idor:` ×2; e2e `IDOR` sweep, `Negative: cross-org …` | — | — | Done with CI evidence |
| R9.3 | Approval | Database triggers, exact version, no self-approval | — | DB `approval:` ×4, `review outcomes …`; e2e S1, S7, `Proposal lifecycle …` | — | — | Done with CI evidence |
| R9.4 | Validation | Strict validators, 422 with nothing stored | `src/lib/validate.ts` | unit `validation:` ×5, `validator:` ×3; DB `answers: validation failure …`; e2e S1 | — | — | Done with CI evidence |
| R9.5 | Functional regression | All older suites rerun | — | e2e 35/35, DB 32/32 (25 + 7), unit 56/56 | — | — | Done with CI evidence |
| R9.6 | Skipped tests are not successes | e2e-m10 counts only tests that ran in that browser and lists them in its result file | `scripts/e2e-m10.mjs` `t()` | result files `e2e-m10-<browser>.json` in the 52858060005 artifact | — | — | Done with CI evidence |
| R9.7 | Schema migrations stay consistent | Payload snapshot regenerated; drift fails CI | `src/migrations/20261230_220000_m10_engagement.json` | 52858060005 `migration-snapshot`: `migrate:create` generated nothing | — | job added; snapshot from run 52853576986 (its SQL equalled the hand-written migration) | Done with CI evidence |
| R9.8 | Document genuine failures and limitations | Path to green and UNTESTED list | `docs/MILESTONES.md` M10 | — | — | — | Done with CI evidence |

## R10 Delivery boundaries

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| R10.1 | Keycloak as a documented, testable boundary | OIDC adapter against a local JWKS; dev persona sign-in replaces it, impossible in production | `src/auth/*`, `src/integration/ports.ts` | contract `identity contract …` ×7; guard ×5; headers-check (production: /auth/dev 404, 0 persona markup) | Realm and client (DR-A1) | — | Simulated by design |
| R10.2 | Axiom decisioning boundary | Port + local engine; fakes that misbehave | `src/integration/*` | contract `decisioning contract …` ×12, `decisioning guard …` | Real Axiom | — | Simulated by design |
| R10.3 | Neo4j boundary | Ontology port, local seeded adapter, fake graph | same | contract `ontology contract …` ×4 | Real graph | — | Simulated by design |
| R10.4 | LangGraph boundary | Workflow executor port, idempotent local executor | same | contract `workflow contract …` ×3; DB `workflow: a repeated execution …` | Real runtime (DR-O2) | — | Simulated by design |
| R10.5 | No invented pricing, customer data or commercial policy | Fictional packages only (validator), fictional labels, demo organisations | `src/collections/config.ts` `packages` | unit `commercial: … pricing only for fictional packages` | Real price book (DR-C1) | — | Requires Mark |
| R10.6 | No deploy, no spending, website unmodified | CI has no deploy step; read-only website clone | `.github/workflows/ci.yml` | 52858060005 job list (no deploy job) | — | — | Done with CI evidence |
| R10.7 | Leadership decision register | 18 decisions: commercial, sign-in, privacy and consent, operations | `docs/DECISION-REGISTER.md` | — | Decisions themselves | written in M10 | Requires Mark |

## W: master spec and workshop items on personalisation and engagement

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| W1 | Start from "What are you trying to achieve?", not name/email/company | Objective-first landing and free-text classifier | `/` | e2e S1 `objective-first entry`, `Landing …` | — | — | Done with CI evidence |
| W2 | Rule attributes: id, version, trigger, conditions, priority, frequency cap, expiry, owner | All are Payload fields | `personalization-rules` | rows R1.2–R1.12 | — | frequency model | Done with CI evidence |
| W3 | Draft → publish → roll back in Payload | Payload drafts + console | `/internal/rules` | e2e S8; DB `rule versioning …` | Two-person publish (DR-O3) | — | Done with CI evidence |
| W4 | Seven-step decision flow: authorise, resolve context, eligibility, rank, select with fallback, deliver, log | `decide()` and the decision log | `src/engine/decision.ts` | unit `decide:` ×3, `ranking …`, `eligibility …`; DB `answers: … logs rule id + version` | — | — | Done with CI evidence |
| W5 | Triggers: first visit, unfinished journey, answer saved, proposal drafted notifies the reviewer, milestone delayed | Seeded rules for each | `src/seed/config-data.ts` | e2e S1 (first visit), S2 (resume), S4 (delayed milestone), Workflow (approver notified once per submission); DB `answers: the Skilljar answer triggers …` | — | — | Done with CI evidence |
| W6 | Trigger: outcome verified | Versioned outcome results with verification by a reviewer who recorded no version (db/portal/006) | `/workspace/journeys/<id>?tab=delivery` | 53049168612 `test`: db-m11 outcome verification ×5, e2e-m11 `Outcome verification` ×3 | Customer-side second signature (DR-M11-2) | M11 item 2 | Done with CI evidence |
| W7 | Link outcome to data capture (DPO): every question has purpose, sensitivity, retention, ontology field, downstream decision | Question schema in Payload | `question-sets` | unit `summary: …`, `branching:` ×6 | Retention enforcement (DR-P2) | — | Done with CI evidence |
| W8 | Protect every row and every table, not only Payload | RLS forced on all portal tables; Payload access functions | `ci/migrate-verified.sh` | `test`: migrate-verified (RLS forced on all portal tables); DB `rls:` ×7 | Keycloak itself (R10.1) | — | Done with CI evidence |
| W9 | Employees get the same experience on behalf of a customer | Consultant delegation; AE desk | `/internal` | e2e S5, S6; m10 `Objectives × personas` (consultant, AE) | — | — | Done with CI evidence |
| W10 | Discovery via forms, chat or agent over the same workflow | Form and a conversation over the same journey, questions and validation (`/workspace/chat`, `?mode=chat`) | `src/engine/conversation.ts`, `ChatDiscovery.tsx` | 53049168612 `test`: unit-m11 conversation tests, e2e-m11 `Conversation` ×4 (Chromium) | Free-text understanding by a model (DR-M11-1, Proposal); Firefox/WebKit not run on the conversation | M11 item 1 | Done with CI evidence |
| W11 | Multichannel engagement configured in Payload | `engagement-templates` with channel and purpose | — | rows R5.1–R5.6 | Real email (DR-P4) | — | Done with CI evidence |
| W12 | Extend the existing event tracking and cookie consent | Same `/track` contract and `wig_consent` format | `docs/WEBSITE-PERSONALISATION.md` | rows R3.1–R3.5 | Shared policy (DR-P1) | — | Done with CI evidence |

## M11: conversation, outcome verification, evidence chain, workflows, admin UI, website demo, portability, cross-browser

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| M11.1 | Conversational discovery over the same journey | Deterministic reply matching, confirm on ambiguity, same validateAnswer on client and server, switch form ↔ conversation | `/workspace/chat` | 53049168612 `test`: unit-m11, e2e-m11 `Conversation` ×4 | Language-model matching (DR-M11-1) | item 1; redundant "Saved:" bubble removed (item 10) | Done with CI evidence |
| M11.2 | Outcome verification | Versioned results, return with a reason, verifier rules enforced by service and database trigger | `db/portal/006`, `OutcomeVerification.tsx` | 53049168612 `test`: db-m11 ×5, e2e-m11 ×3 | Customer-side owner (DR-M11-2) | item 2 | Done with CI evidence |
| M11.3 | Engagement-to-outcome evidence chain | event → rule → shown → interaction → measured → verified per correlation, with denominators | `src/engine/evidence.ts`, `/internal/evidence` | 53049168612 `test`: db-m11 ×2, e2e-m11 `Evidence chain` | Causal attribution needs a holdout (DR-M11-3); the report says "observed association" | item 3 | Done with CI evidence |
| M11.4 | Human workflows: assigned actions | Routed actions, assignee-only moves, append-only history, 403/404 rules | `db/portal/007`, `/workspace/actions` | 53049168612 `test`: db-m11 ×3, e2e-m11 `Assigned actions` ×3 | — | item 4 | Done with CI evidence |
| M11.4a | Action routing and due dates | Demonstration routing from memberships with fixed offsets, labelled on screen | DR-M11-4 | routing asserted in db-m11 | Team queues and SLAs (Requires Mark) | — | Simulated by design |
| M11.5 | Real Payload admin UI configures a new experience | Admin UI flow (16 checks) incl. invalid config refused, publish, versions, restore | `scripts/e2e-admin.mjs` | 53049168612 `e2e-admin` 16/16 | Firefox/WebKit admin; real admin SSO (DR-A3) | item 5; stale expected error toast closed before the success screenshot (item 10) | Done with CI evidence |
| M11.6 | Website personalisation across site and portal | Local demo `/demo/website` with the same consent cookie and /track contract | DR-M11-6 | 53049168612 `test`: e2e-m11 `Website demo` ×4 | The real public website (DR-P1, DR-M11-6) | item 6 | Simulated by design |
| M11.7 | Docker Compose portability (Postgres 17 + app) | `docker-compose.yml`, `Dockerfile` (node user), secrets required from a gitignored `.env`, settings from `.env.example` | CI job `compose-smoke` | 53049168612 `compose-smoke`: build, both health checks, migrations 7/7 + seed in the container; / 200; /workspace 200 carrying the redirect to /sign-in?next=/workspace (meta refresh + NEXT_REDIRECT 307) and no workspace content; /sign-in 200 with personas; /admin 200 carrying the redirect to /admin/login; /admin/login 200; torn down | Production image, TLS, real reverse proxy | item 7 | Done with CI evidence |
| M11.8a | Legacy e2e suite on Firefox | Matrix job `e2e-xbrowser (firefox)` | `scripts/e2e.mjs` `E2E_BROWSER` | 53049168612 `e2e-xbrowser (firefox)`: legacy 35/35, core 9/9 | — | item 8 (fixes in MILESTONES M11) | Done with CI evidence |
| M11.8b | Legacy e2e suite on WebKit (Playwright WebKit on Linux, not Safari) | Matrix job `e2e-xbrowser (webkit)` | same | 53049168612 `e2e-xbrowser (webkit)`: legacy 35/35, core 9/9, PARTIAL 1 | `Runner controls`: the reload step runs as `goto(same URL)` on WebKit only, after five runs crashed the WebKit page process on the next navigation (52889131548, 52890430573, 52892506323, 52893907044, 52896113911). Cause: Playwright 1.56.1's WebKit 26.0 build 2215 (microsoft/playwright#37766, #43949; fixed from 1.57, stack pinned). View-transition hypothesis not supported (repro 0/16, run 53045658448). Real `page.reload()` on WebKit and real Safari UNTESTED | item 8; documented in scripts/e2e.mjs and MILESTONES M11 closeout | Partial |
| M11.9 | Decision register in four tiers | Tiers 1–4, status labels, one-page Decisions for Mark (tiers 1–3) | `docs/DECISION-REGISTER.md` | — | The decisions themselves | item 9 | Requires Mark |
| M11.10 | UI nits | No "Saved:" bubble in the conversation; admin success screenshot without the stale error toast; meter target label under its mark; history time kept on its line; phone rule-card action alignment | `ChatDiscovery.tsx`, `ui.tsx`, `portal.css`, `scripts/e2e-admin.mjs` | 53049168612 `test` (e2e 35/35, e2e-m11 16/16, screenshots in artifact `evidence`) and `e2e-admin` 16/16 | History-wrap and phone-alignment nits checked by screenshot only | item 10 | Done with CI evidence |
| M11.10a | Freeze: one fully green run, PR ready for review | All nine jobs green; PR #2 marked ready for review (not merged) | PR #2 | 53049168612: 9 of 9 jobs green (first: 53045658448) | — | item 10 | Done with CI evidence |
| M11.11 | DB test counting corrected | DB test files no longer call process.exit(0) in after(), which hid each file's last test | scripts/db-*-test.ts | 53049168612 `test`: DB 44/44 (db 26/26, db-m10 8/8, db-m11 10/10) | — | M10 "DB 32/32" was 32 reported of 34 defined | Done with CI evidence |

## M12: Decepticon-method review findings, session revocation, journey templates, chat live region

All rows: CI run **53084018266** on `1b93a3c` (branch `m12`, PR #3) unless another run is named. Red proof for every finding:
run `53079817734` on `5d7e117`, job `test` 164366741096 (docs/SECURITY-REVIEW.md §5).

| # | Original requirement | Existing implementation | Supporting code / screen | Actual test evidence | Missing | Changes made | Final status |
|---|---|---|---|---|---|---|---|
| M12.F12 | Completing discovery cannot pull a journey past the editable stages back to recommend | Journey row lock + editable-stage guard, audited 409 | `services.ts` `completeDiscovery`, `repo.lockJourney` | red 53079817734; green 53084018266 `test`: db-m12 `F12 …` ×2 | — | F12 Medium | Done with CI evidence |
| M12.F13 | Outcome verify / return bound to the version the reviewer saw | Required `version`, 409 when stale, 422 when missing; controls send the rendered version | `services.ts` `outcomeAction`, `OutcomeVerification.tsx` | red 53079817734; green 53084018266 `test`: db-m12 `F13 …`, e2e-m12 `Outcome review over HTTP …` | A version diff for the reviewer | F13 Medium | Done with CI evidence |
| M12.F14 | One live proposal per journey | Partial unique index `proposals_one_live` + journey lock; 23505 → 409 | `db/portal/008`, `services.ts` `createDraftProposal`, `api.ts` | red 53079817734 (4 live from 4 requests); green 53084018266 `test`: db-m12 `F14 …` ×2 | — | F14 Medium | Done with CI evidence |
| M12.F15 | Strict request schemas refuse inherited property names | `Object.hasOwn` in `v.object` | `src/lib/validate.ts` | red 53079817734; green 53084018266 `test`: unit-m12 `F15 …` ×2 | — | F15 Low | Done with CI evidence |
| M12.F16 | One engagement interaction per person, kind and decision | Unique index `journey_events_interaction_once`, `ON CONFLICT DO NOTHING` | `db/portal/008`, `engagement.ts` `recordInteraction` | red 53079817734 (2 from 8); green 53084018266 `test`: db-m12 `F16 …` ×2 | — | F16 Low | Done with CI evidence |
| M12.H1 | Content-variant links are portal paths only | `validators.path` on `content-variants.href` | `src/collections/config.ts` | red 53079817734; green 53084018266 `test`: unit-m12 `H1 …` | — | H1 hardening | Done with CI evidence |
| M12.S1 | Server-side session revocation: a copied cookie is refused after sign-out (ASVS 7.4.1) | `portal.sessions` (forced RLS, no grants), `open_session` / `revoke_session` / 2-argument `resolve_principal`; session id in the cookie | `db/portal/008`, `actor.ts`, `session.ts`, `auth/*` | 53084018266 `test`: db-m12 `sessions: …` ×4, db-test `rls: the identity resolver …`, guard `session cookie …`, e2e-m12 `Sessions: …` ×3, e2e-faults `Sign-in with the database down fails closed` | Keycloak end-session on sign-out (Requires Mark); idle timeout | R1 | Done with CI evidence |
| M12.S2 | "Sign out everywhere" control | Account page, `data-testid="sign-out-everywhere"` | `/workspace/account` (screenshot `screenshots/m12/chromium/account-sign-out-everywhere.png`) | 53084018266 `test`: e2e-m12 `Sessions: "Sign out everywhere" …` | Listing sessions | — | Done with CI evidence |
| M12.T1 | Journey templates: an administrator configures the customer-facing stages with no code change | Payload `journey-templates` (drafts, versions, admin-only writes, published-only runtime reads), migration `20270101_025910_m12_journey_templates` from the migration-snapshot artifact of run 53079131728, seeded `standard`, stage tracker reads the objective's template | `src/collections/config.ts`, `src/engine/journeyTemplate.ts`, journey page | 53084018266 `e2e-admin`: `Journey template (M12): …` and `Journey template, no code change (M12): …`; `test`: unit-m12 ×4, e2e-m12 `Journey template: …`; `migration-snapshot`: snapshot current | — | item 4 | Done with CI evidence |
| M12.C1 | Chat errors announced once by screen readers | No `role="alert"` inside the `role="log"` live region | `ChatDiscovery.tsx` | 53084018266 `test`: e2e-m12 `Conversation: an error note is announced by the log only …` | A real screen-reader pass (U5) | item 5 | Done with CI evidence |
| M12.D1 | Decepticon tool run (`decepticon.yml`) | Manual-dispatch workflow pinned to upstream `8d4f4f6` and CLI 1.5.2 | `.github/workflows/decepticon.yml` | **Not yet run**: needs a repo secret from Ram; upstream removed the action after 8d4f4f6 | The run itself (paid model usage) | — | Requires Mark |

## UNTESTED at the M11 freeze (kept honest; none of these is claimed)

| # | Not tested | What exists instead | Decision / row | Final status |
|---|---|---|---|---|
| U1 | Real Keycloak sign-in | OIDC adapter tested against a local JWKS (contract tests); dev personas otherwise | DR-A1 | Untested |
| U2 | Real reverse proxy / TLS in front of the app | Headers and CSP checked on `next start` directly; compose publishes port 3000 without TLS | DR-O1 | Untested |
| U3 | Real email delivery | Email is a preview adapter; nothing is sent | DR-P4 | Untested |
| U4 | Real Safari and real devices | Only Playwright WebKit on Linux, which is not Safari; no iOS/macOS device runs | R8.7 | Untested |
| U5 | Screen reader | axe and keyboard checks only; no VoiceOver/NVDA/JAWS pass | R8.7 | Untested |
| U6 | File uploads | Evidence is a text reference; no upload path exists or is tested | — | Untested |
