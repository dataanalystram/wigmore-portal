# Requirements traceability

M12 (1 Jan 2027): run 53084018266 on `1b93a3c` (branch `m12`, PR #3), all nine jobs green; M12 rows at the end of the table.

M11 final 31 Dec 2026: run 53049168612 on `4c4bff3` (branch `m11`, PR #2), all nine jobs green (correction: an earlier version of this line called run 52893907044 all green; it had 8 of 9). M11 rows at the end. The M10 line below is kept as it was, with one correction: its "DB 32/32" counted 32 reported tests of 34 defined (each DB file's last test was cut off by process.exit in after(); fixed in M11).

Updated 30 Dec 2026 (night, M10) at commit `47a058e` of branch `m10` (PR #1). CI evidence: run 52858060005, all five jobs green (unit 56/56, contract 27/27, guard 5/5, DB 32/32, headers-check 174/174, e2e 35/35, e2e-m10 Chromium 14/14, Firefox 9/9, WebKit 9/9, faults 3/3). M10 requirements are traced row by row in `docs/COVERAGE-MATRIX.md`; this file keeps the master-spec rows.

Status means:
- **Done**: a test that actually ran in a cited CI run, or a document that is the deliverable itself.
- **Partial**: built, but part of the evidence is missing.
- **Not started**: not built.

"Local" means the test ran in the build sandbox. "CI" means GitHub Actions; a row is Done on CI evidence only when the cited run actually executed it.

Evidence files referred to as local-*.txt are in docs/evidence/ (for example local-2026-12-30-unit.txt).

| ID | Requirement | Source | Status | Evidence | Notes |
|---|---|---|---|---|---|
| R1.1 | Senior architect, UX and full-stack role; not a generic dashboard, CRM or chatbot | §1 | Done | docs/M0-CHECKPOINT.md §1, §4 | Objective-first journey; no chat |
| R1.2 | Simplest architecture; no over-engineering or speculative capabilities | §1, §26 | Done | M0 §5; no extra services; docs/DECISIONS.md | One Next.js app with Payload and Postgres |
| R2.1 | Starts from "What would you like to achieve today?" | §2, §10 | Done | `src/app/(portal)/page.tsx` h1; e2e S1 passed in CI run 52810235854 (job `test`) |  |
| R2.2 | Chain: objective → data → context → recommendation → workflow → roadmap → proposal → implementation → outcome | §2 | Done | docs/WORKFLOW.md; e2e `Workflow education|migration|retention|general` (objective → discovery → recommendation → roadmap → review → acceptance → delivery → measure, one per objective family) passed in CI run 52832235165 (job `test`) |  |
| R2.3 | Axiom not exposed in customer branding | §2, chat | Done | UI copy says "Wigmore portal"; "Axiom" appears only in code and docs | |
| R3.1 | Objective ↔ data capture ↔ outcome linkage | §3 | Done | Every question has purpose, decision, ontologyField (`src/seed/config-data.ts`); M0 §4.6 | |
| R3.2 | Trigger-based personalisation | §3, §13 | Done | `src/engine/decision.ts`; unit 37/37 in CI run 52832235165 (job `test`); e2e S2, S4, S8, Workflow (acceptance next action) | |
| R3.3 | Multichannel engagement via Payload | §3, §15 | Done | `engagement-templates` (channel, purpose, kind); channel policy `src/engine/channels.ts`; unit `multichannel:` ×5, DB-m10 ×3, e2e-m10 `Multichannel …` ×2 in CI run 52858060005 (job `test`) | Email is preview only by design (DR-P4, Requires Mark); COVERAGE-MATRIX R5 |
| R3.4 | Extend existing event tracking and cookie consent | §3, §4 | Done | Website `/track` contract and `wig_consent` format mirrored (`docs/WEBSITE-PERSONALISATION.md`); DB `website events: …`, e2e-m10 `Website personalisation …` ×2 in Chromium, Firefox and WebKit, CI run 52858060005 | Shared policy, retention and identity stitching: DR-P1–P3 (Requires Mark); COVERAGE-MATRIX R3 |
| R4.1 | Inspect the existing site (architecture, Payload, DB, ids, auth, events, consent, headers, UI, CI) | §4 | Done | M0 §3 reuse table | HubSpot: the site has crmId only, so no HubSpot client exists |
| R4.2 | Reuse assessment: exists / reuse / build / out of scope | §4 | Done | M0 §3 | |
| R4.3 | Do not modify the site repo | §4, brief | Done | Clone read-only; nothing pushed to the existing Wigmore website repo (private) | |
| R4.4 | No library upgrades without reason | §4, chat | Done | package.json pins = site pins; ADR 0003 keeps next 16.4.5 | Upgrade to 16.5.2 escalated |
| R5.1 | Enterprise references researched (SAP, Microsoft, Adobe, Oracle, Dock, Trumpet, Gainsight PX and JO, Pendo) | §5 | Partial | M0 §2.1 with URLs | Trumpet and Oracle not opened this session (stated) |
| R5.2 | OSS references evaluated with licences | §5 | Done | M0 §2.2 | No code copied |
| R6.1 | Design gallery research with recorded patterns | §6, chat | Done | M0 §2.3; docs/THIRD-PARTY.md | |
| R6.2 | Premium, non-template look; no gradients, bento or decorative icons | §6, chat | Done | portal.css; docs/DESIGN-REVIEW.md passes 3–5 on CI screenshots; pass-5 fixes asserted by e2e `Design…` in CI run 52832235165 (job `test`) | |
| R7.1 | Same stack and versions | §7, brief | Done | package.json; ADR-001 | |
| R7.2 | Tailwind aligned with conventions | §7 | Done (deviation) | ADR-002: the site has no Tailwind | |
| R7.3 | One motion system; GSAP and Lenis only if needed | §7 | Done | ADR-004; CSS plus View Transitions only | |
| R7.4 | Integration boundaries: Keycloak, Axiom, Neo4j, LangGraph, events | §7, §18 | Done | `src/integration/ports.ts`, `local.ts`; `src/auth/keycloak.ts` | Real adapters not built (by design) |
| R8.1 | Seven user types on one system | §8 | Done | Personas in seed; DB tests use 9 personas (25/25 in CI run 52832235165 (job `test`)); e2e access matrix | |
| R8.2 | A role never grants organisation access by itself | §8 | Done | DB tests "roles alone grant nothing", "expired delegation" in CI run 52832235165 (job `test`) | |
| R9.1 | Public: landing, explore objectives, products, discovery, resources, sign-in | §9 | Done | page.tsx, explore/[key], sign-in | Resources are fictional illustrative examples, labelled |
| R9.2 | Workspace: overview, objectives, assessments, recommendations, roadmaps, proposals, progress, outcomes, resources, messages, account | §9 | Done | workspace/*, journey tabs | Grouped per journey rather than one page each (§9: no pages just to fill navigation) |
| R9.3 | Internal: customer selection, journeys, requirements review, proposal review, approval queue, decision history | §9 | Done | internal/*, journey Decisions tab | |
| R9.4 | Payload admin: configuration, rules, question sets, templates, engagement, decision logs, audit | §9, §14 | Partial | Collections in `src/collections/config.ts` | Decision and audit logs are in the portal schema, viewed in the journey Decisions tab, not in Payload (ownership boundary, ADR-006) |
| R10.1 | Free-text objective plus 8 starting points plus product entries (Skilljar, Gainsight CS, Staircase) | §10 | Done | Seed OBJECTIVES (8); landing product band; classifier unit test | |
| R11.1 | Configurable engine: single, multi, text, number, date, conditional, required/optional, branching, validation, unknown/NA, prev/next, save/resume, revisions, summaries, missing info, versioning | §11 | Done | discovery.ts; unit and DB (revisions, validation) in CI run 52832235165 (job `test`); e2e `Runner controls…` | NA is enabled per question (none seeded with NA allowed) |
| R11.2 | Education branches A/B/C, migration, retention on one engine | §11 | Done | unit branching; e2e S1–S5 and the four Workflow runs in CI run 52832235165 (job `test`) | |
| R11.3 | No contact or commercial data at the start | §11 | Done | No contact fields in any question set | |
| R12.1 | Summary: objective, requirements, systems, constraints, success, missing, assumptions, readiness gaps; user can correct | §12 | Done | summarize(); journey Summary tab with "Correct" links | |
| R12.2 | Recommendation: pathway, why, alternatives, prerequisites, dependencies, risks, benefits, next steps | §12 | Done | recommend(); Recommendation tab | |
| R12.3 | Deterministic; labelled as seeded, not ontology-backed | §12 | Done | `source: 'seeded-deterministic'`; UI label | |
| R13.1 | 7-step decision pipeline | §13 | Done | decision.ts plus services.runDecision; unit tests | |
| R13.2 | Example rules (first visit, returning, objective selected, answer saved, incomplete, completed, proposal generated, milestone delayed, outcome verified, proposal approved → acceptance) | §13, board 07 | Done | Seed RULES (13, incl. `proposal-approved-accept`); unit "decide"; DB rule log; e2e Workflow (acceptance next action links to the journey) in CI run 52832235165 (job `test`) | |
| R13.3 | Rule attributes, including frequency and effective dates | §13 | Done | PersonalizationRules collection | |
| R13.4 | Lifecycle: draft → preview/test → publish → monitor → revise/roll back | §13, board 17 | Done | Rule console + rulesAdmin.ts; DB rule-versioning test; e2e S8 (simulate → publish → edit → roll back) and Rule console disable/enable passed in CI run 52810235854 (job `test`) |  |
| R13.5 | A rule can never override auth or approvals | §13 | Done | ALLOWED_ACTIONS; `decide(authorized:false)` → null (unit) | |
| R14.1 | Payload: objectives, question sets, journey templates, rules, content variants, engagement and channel templates | §14 | Partial | 7 collections | Journey templates are a key on the objective plus `pathways`; there is no separate collection (documented) |
| R14.2 | An admin can add an objective without a frontend rebuild | §14 | Done | All UI renders from Payload configuration | |
| R15.1 | Engagement: preferences, consent, eligibility, frequency, dedupe, suppression, delivery status | §15 | Done | DB tests "dedupe", "reminder sweep" in CI run 52832235165 (job `test`); e2e S6, Workflow (one approver notice per submission) | |
| R16.1 | Roadmap contents | §16 | Done | buildRoadmap; unit test; Roadmap tab | |
| R16.2 | Draft proposal contents; fictional pricing labelled | §16 | Done | createDraftProposal; priceDraft unit test (fictional enforced) | |
| R16.3 | Governed approval; unauthorised users cannot approve or alter an approved quote; review can approve, return or decline | §16 | Done | unit 7×7 transition matrix; DB approval suite and `review outcomes…` (migration 004: terminal states, review rows) in CI run 52832235165 (job `test`); e2e S1, S7, Proposal lifecycle, Workflow runs (decline, withdraw, revise → v2 with v1 unchanged and immutable) | Approval authority matrix: Requires Mark |
| R17.1 | Workspace continuity items | §17 | Done | workspace/page.tsx | |
| R17.2 | Outcomes: metric, baseline, target, actual, period, evidence, status; demo data flagged | §17 | Done | unit outcome maths and meter scale; e2e S4, Workflow (measurement period set, stage Measure, beyond-target meter) in CI run 52832235165 (job `test`) | |
| R18.1 | Typed Axiom interfaces (8) with local implementations | §18 | Done | ports.ts / local.ts; DB idempotency test in CI run 52832235165 (job `test`) | Port contract tests are part of the unit and DB suites |
| R19.1 | Org isolation, server-side auth, resource checks, least privilege | §19 | Done | RLS plus DB tests as portal_app (25/25 in CI run 52832235165 (job `test`)); e2e IDOR | |
| R19.2 | Secure sessions, input validation, parameterised queries, IDOR, mass assignment, CSRF | §19 | Done | Guard 5/5, validator units, DB IDOR tests; e2e S2 negative (CSRF Origin, Origin null, 413, 415, 401) and IDOR check (21 other-org vs random-id probes, all 404 with identical bodies) passed in CI run 52810235854 (job `test`) |  |
| R19.3 | Headers and CSP; rate limits; PII minimisation; redacted logs; audit trail | §19 | Done | `src/proxy.ts` per-request nonce CSP (no script `unsafe-inline`) + `next.config.mjs`; CI step "Production build serves no persona sign-in; HTTP security headers and nonce CSP": headers-check 174/174 in CI run 52832235165 (job `test`); e2e `Console` (no CSP violation or other console error on any page); rate-limit e2e; logRedact; audit rows for allowed and denied writes (e2e Workflow) | Payload admin keeps a static policy with `unsafe-inline` (documented exception) |
| R19.4 | Uploads handled safely | §19 | Not started | — | No uploads in scope; evidence is structured text (M0 §1) |
| R19.5 | Keycloak-compatible boundary; dev switcher impossible in production | §19 | Done | keycloak.ts; guard 5/5; CI step "Production build serves no persona sign-in": json 404, form 404, persona markup 0, in CI run 52810235854 (job `test`) | Real Keycloak not exercised (no realm) |
| R19.6 | No claim that production security is complete | §19 | Done | M0 §11, this file | |
| R20.1 | Planning artefacts (requirements, roles, sitemap, diagrams, decision flow, triggers, mapping, ERD, architecture, access matrix, threat model, milestones, research, ADRs) | §20 | Done | M0 §1–§11; docs/adr/ | |
| R20.2 | Deviations from the V3 board listed | §20, chat | Done | M0 §10 (D1–D10) | |
| R21.x | Milestones M0–M10 in order, with a report for each | §21, §28 | Done | docs/MILESTONES.md (M10 with CI counts, run 52858060005) |  |
| R22.1 | Unit tests (branching, validation, rules, eligibility, ranking, fallback, outcomes, status transitions) | §22 | Done | `scripts/unit-test.ts`: 37/37 in CI run 52832235165 (job `test`) | |
| R22.2 | DB tests (isolation, permissions, unauthorised access, RLS, persistence, rule versioning, transactions, approvals) | §22 | Done | `scripts/db-test.ts` as portal_app: 25/25 in CI run 52832235165 (job `test`) | |
| R22.3 | E2E: 10 scenarios plus the end-to-end workflow | §22, chat | Done | `scripts/e2e.mjs`: 35/35; `scripts/e2e-m10.mjs`: Chromium 14/14, Firefox core 9/9, WebKit core 9/9; e2e-faults 3/3; all in CI run 52858060005 (job `test`) | The 35 older tests run in Chromium only; WebKit on Linux is not Safari |
| R22.4 | Accessibility (keyboard, labels, focus, SR, contrast, reduced motion, axe) | §22 | Done | axe (wcag2a/2aa/21aa) on 68 page states, 0 serious/critical; Keyboard only, skip link, Reduced motion in CI run 52832235165 (job `test`) | Screen-reader run by a person: UNTESTED |
| R22.5 | Desktop, tablet and mobile | §22 | Done | Responsive × reduced motion: 15 screens × 1440 / 834 / 390, no overflow, no clipped text, no clipped select option, axe clean, in CI run 52832235165 (job `test`) |  |
| R22.6 | Stable test ids; unique HTML ids | §22, chat | Done | Duplicate id / data-testid crawler on 68 page states: 0 duplicates, 0 missing critical ids, in CI run 52832235165 (job `test`) |  |
| R22.7 | Dependency audit, secret scan, security tests | §22 | Done | CI run 52858060005: `dependencies` (audit gate), `secrets-scan` (gitleaks), `static-analysis` (Semgrep), `migration-snapshot` success; client bundle scan; headers-check 174/174 | js-yaml 4.3.3 for GHSA-2xrw-5p2q-h55j (M10); one reviewed gitleaks fingerprint (prose) in `.gitleaksignore` |
| R23.1–8 | 8 demo scenarios on one engine | §23 | Done | e2e S1–S8 each passed in a browser with its persona in CI run 52810235854 (job `test`) |  |
| R24.1 | Pilot evidence measured, no invented baselines | §24 | Done | pilotMetrics(); DB test; UI "no improvement claimed" | |
| R25.1 | README, env example, Docker Compose, migrations, seed, test commands, docs, evidence, limitations | §25 | Done | README.md, .env.example, docker-compose.yml, migrations, seed, docs/; `docker compose up -d --build`, both health checks, migrations and seed in the app container: CI run 53049168612 (job `compose-smoke`) | Not a production image; TLS and a real proxy UNTESTED |
| R25.2 | No deploy, spend or live data; repository visibility | §25 | Done | github.com/dataanalystram/wigmore-portal is public (changed after M9): fictional data only, no real names, transcript text, internal addresses or private repository names (checked in M10) | No deploy job in CI |
| R27 | Definition of done | §27 | Partial | Rows above; docs/WORKFLOW.md gap table | Remaining: real Keycloak, hosting, owners' decisions (WORKFLOW.md "Requires Mark" rows) |
| R28 | Research → design → build in order; stop only for escalations | §28 | Done | M0 first; escalations listed in HANDOFF | |
| C1 | Named "Wigmore Portal" | chat | Done | Repo name; UI brand | |
| C2 | No AI slop: copy, visuals and type | chat | Done | docs/DESIGN-REVIEW.md passes 3–5 on CI screenshots |  |
| C3 | Research-backed ADRs in docs/adr with sources | chat | Done | docs/adr/0001–0004 | |
| C4 | Pinned versions respected | chat | Done | package.json; ADR 0003 | |
| C5 | Fictional labels on demo data and prices | chat | Done | `.fictional` labels; priceDraft guard (unit) | |
| C6 | RLS verified with the non-privileged role | chat | Done | DB test "portal_app is not superuser…" plus 0-row checks in CI run 52832235165 (job `test`) | |
| C7 | No confidential content sent to external services | chat | Done | Research used only public queries; no customer data exists | |
| C8 | Screenshots at 1440 of key screens | chat | Done | docs/screenshots/*.png (evidence artifact of run 52832235165) |  |
| C9 | 21st.dev and gallery adaptations recorded with licence | chat | Done | docs/THIRD-PARTY.md | Patterns only; no code copied |
| C10 | Confidence and known limits per milestone | chat | Done | docs/MILESTONES.md | |
| C11 | zod: justify or replace | chat | Done | ADR 0001; zod removed | |
| W1 | End-to-end workflow defined (steps, personas, entry/exit, states, data, audit, permissions, errors, screens, routes, test ids, hand-offs) and cross-checked against prompt, notes and board | task | Done | docs/WORKFLOW.md (gap table G1–G35 with Confirmed / Proposal / Requires Mark) | |
| W2 | One continuous e2e journey per objective family, every proposal transition including decline, return for changes and resubmission as v2 with v1 immutable | task | Done | e2e `Workflow education|migration|retention|general` in CI run 52832235165 (job `test`); unit 7×7 matrix | |
| W3 | No page logs console errors | task | Done | e2e `Console` in CI run 52832235165 (job `test`) (only the 4xx lines the negative tests ask for, counted separately) | |
| W4 | HTTP security headers and CSP checked in CI | task | Done | headers-check 174/174 in CI run 52832235165 (job `test`) | |
| M10 | Ram's ten M10 requirements (personalisation configuration, experiences, website personalisation, in-app engagement, multichannel, evidence, end-to-end coverage, design and accessibility, security and regression, delivery boundaries) | M10 brief | Done (see matrix) | `docs/COVERAGE-MATRIX.md`: 68 done with ci evidence, 4 partial, 5 simulated by design, 4 requires mark, 3 untested of 84 rows; CI run 52858060005 | Partial, Requires Mark and Untested rows are listed there and in MILESTONES M10 |
| M10.I | Interaction inventory: every control classified | M10 brief §7 | Done | `docs/INTERACTION-INVENTORY.md` from `interactions.json` of CI run 52855775438 | One broken control (Correct) fixed |
| M10.D | Leadership decision register | M10 brief §10 | Done | `docs/DECISION-REGISTER.md` (18 decisions) | The decisions are Mark's |
| M11.1 | Conversational discovery over the same journey | M11 brief item 1 | Done | CI run 53049168612 (job `test`): unit-m11, e2e-m11 Conversation ×4 | Chromium only |
| M11.2 | Outcome verification | item 2 | Done | CI run 53049168612 (job `test`): db-m11, e2e-m11 | Customer-side signature: DR-M11-2 |
| M11.3 | Engagement-to-outcome evidence | item 3 | Done | CI run 53049168612 (job `test`): db-m11, e2e-m11 | Observed association only (DR-M11-3) |
| M11.4 | Human workflows (assigned actions) | item 4 | Partial | CI run 53049168612 (job `test`): db-m11, e2e-m11 | Routing and due dates are demonstration values (DR-M11-4, Requires Mark) |
| M11.5 | Payload admin UI verified | item 5 | Done | CI run 53049168612 (job `e2e-admin`): 16/16 | Chromium only |
| M11.6 | Website personalisation demo | item 6 | Partial | CI run 53049168612 (job `test`): e2e-m11 Website demo ×4 | Simulated by design: local demo, not the public site |
| M11.7 | Docker Compose portability | item 7 | Done | CI run 53049168612 (job `compose-smoke`): build, both health checks, migrations 7/7 + seed in the container; / 200; /workspace 200 carrying the redirect to /sign-in?next=/workspace (meta refresh + NEXT_REDIRECT 307) and no workspace content; /sign-in 200 with personas; /admin 200 carrying the redirect to /admin/login; /admin/login 200; torn down | Not a production image |
| M11.8 | Legacy e2e on Firefox and WebKit | item 8 | Partial | CI run 53049168612 (jobs `e2e-xbrowser (firefox|webkit)`): firefox 35/35 + 9/9, webkit 35/35 + 9/9 with 1 PARTIAL step | Firefox done. WebKit: the Runner controls reload runs as goto(same URL) because of a Playwright 1.56.1 WebKit crash (MILESTONES M11 closeout). Playwright WebKit on Linux is not Safari |
| M11.9 | Decision register tiers | item 9 | Done | `docs/DECISION-REGISTER.md` (the deliverable) | Decisions are Mark's (Requires Mark) |
| M11.10 | Final matrix and freeze | item 10 | Done | CI run 53049168612: all nine jobs green; `docs/COVERAGE-MATRIX.md` M11 and UNTESTED sections; PR #2 ready for review, not merged | UNTESTED: real Keycloak, real proxy/TLS, real email, real Safari and devices, screen reader, file uploads |
| M12.1 | Decepticon-method review: findings F12 onwards, each proven by a failing test before its fix | M12 brief, tasks 1–2 | Done | Red: run 53079817734 (job `test` 164366741096): unit-m12 2 fail, db-m12 7 fail. Green: run 53084018266 (job `test`): unit-m12 7/7, db-m12 11/11 | docs/SECURITY-REVIEW.md §5: F12–F14 Medium, F15–F16 Low, H1 hardening |
| M12.2 | Server-side session revocation (migration 008, session id in the cookie, sign out everywhere, e2e copied-cookie test) | task 3 | Done | Run 53084018266 (job `test`): db-m12 `sessions: …` ×4, db-test `rls: the identity resolver …`, guard 5/5, e2e-m12 `Sessions: …` ×3, e2e-faults 4/4 | Keycloak end-session: Requires Mark |
| M12.3 | Journey templates: migration committed, `standard` seeded, template on the stage tracker, admin create → publish → customer sees it | task 4 | Done | Run 53084018266 (jobs `e2e-admin` 20/20, `test` e2e-m12, `migration-snapshot` current) | |
| M12.4 | Chat: no `role="alert"` inside the live log | task 5 | Done | Run 53084018266 (job `test`): e2e-m12 `Conversation: an error note is announced by the log only …` | Real screen reader UNTESTED (U5) |
| M12.5 | Decepticon tool run | task 6 | Not started | `decepticon.yml` not yet run: needs a repo secret from Ram; upstream removed the action after 8d4f4f6. Never counted as a pass | Requires Mark (paid model usage) |
| M12.6 | One fully green run: 9 jobs, authz matrix, supply chain, SBOM | task 7 | Done | Run 53084018266 on `1b93a3c`: 9 of 9 jobs green (docs/SECURITY-REVIEW.md §5.4) | |
