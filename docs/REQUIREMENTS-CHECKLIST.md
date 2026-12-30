# Requirements traceability

Updated 30 Dec 2026, ~18:20 GMT, at commit `89311ff` of `main`. CI evidence: run 52810235854, all four jobs green.

Status means:
- **Done**: evidence exists (a file, or a test that actually ran).
- **Partial**: built, but part of the evidence is missing.
- **Not started**: not built.

"Local" means the test ran in the build sandbox. "CI" means GitHub Actions; a row is Done on CI evidence only when the cited run actually executed it.

Evidence files referred to as local-*.txt are in docs/evidence/ (for example local-2026-12-30-unit.txt).

| ID | Requirement | Source | Status | Evidence | Notes |
|---|---|---|---|---|---|
| R1.1 | Senior architect, UX and full-stack role; not a generic dashboard, CRM or chatbot | §1 | Done | docs/M0-CHECKPOINT.md §1, §4 | Objective-first journey; no chat |
| R1.2 | Simplest architecture; no over-engineering or speculative capabilities | §1, §26 | Done | M0 §5; no extra services; docs/DECISIONS.md | One Next.js app with Payload and Postgres |
| R2.1 | Starts from "What would you like to achieve today?" | §2, §10 | Done | `src/app/(portal)/page.tsx` h1; e2e S1 passed in CI run 52810235854 (job `test`) |  |
| R2.2 | Chain: objective → data → context → recommendation → workflow → roadmap → proposal → implementation → outcome | §2 | Done | services.ts; unit 35/35, DB 24/24 and e2e S1 (objective → discovery → recommendation → proposal → approval → acceptance → delivery milestones) passed in CI run 52810235854 (job `test`) |  |
| R2.3 | Axiom not exposed in customer branding | §2, chat | Done | UI copy says "Wigmore portal"; "Axiom" appears only in code and docs | |
| R3.1 | Objective ↔ data capture ↔ outcome linkage | §3 | Done | Every question has purpose, decision, ontologyField (`src/seed/config-data.ts`); M0 §4.6 | |
| R3.2 | Trigger-based personalisation | §3, §13 | Done | `src/engine/decision.ts`; unit 34/34 (local-2026-12-30-unit.txt) | |
| R3.3 | Multichannel engagement via Payload | §3, §15 | Partial | `engagement-templates` collection; engagements table; DB dedupe and sweep tests local | Email is preview only, by design |
| R3.4 | Extend existing event tracking and cookie consent | §3, §4 | Partial | `journey_events` (SQL-only, no browser id); consent rules for email | Does not call the site's `/track`. Service events: decision Requires Mark (DPO) |
| R4.1 | Inspect the existing site (architecture, Payload, DB, ids, auth, events, consent, headers, UI, CI) | §4 | Done | M0 §3 reuse table | HubSpot: the site has crmId only, so no HubSpot client exists |
| R4.2 | Reuse assessment: exists / reuse / build / out of scope | §4 | Done | M0 §3 | |
| R4.3 | Do not modify the site repo | §4, brief | Done | Clone read-only; nothing pushed to the existing Wigmore website repo (private) | |
| R4.4 | No library upgrades without reason | §4, chat | Done | package.json pins = site pins; ADR 0003 keeps next 16.4.5 | Upgrade to 16.5.2 escalated |
| R5.1 | Enterprise references researched (SAP, Microsoft, Adobe, Oracle, Dock, Trumpet, Gainsight PX and JO, Pendo) | §5 | Partial | M0 §2.1 with URLs | Trumpet and Oracle not opened this session (stated) |
| R5.2 | OSS references evaluated with licences | §5 | Done | M0 §2.2 | No code copied |
| R6.1 | Design gallery research with recorded patterns | §6, chat | Done | M0 §2.3; docs/THIRD-PARTY.md | |
| R6.2 | Premium, non-template look; no gradients, bento or decorative icons | §6, chat | Partial | portal.css; docs/DESIGN-REVIEW.md passes 3–4 on CI screenshots (run 52810235854) | Two screenshot design rounds done; open items listed in DESIGN-REVIEW |
| R7.1 | Same stack and versions | §7, brief | Done | package.json; ADR-001 | |
| R7.2 | Tailwind aligned with conventions | §7 | Done (deviation) | ADR-002: the site has no Tailwind | |
| R7.3 | One motion system; GSAP and Lenis only if needed | §7 | Done | ADR-004; CSS plus View Transitions only | |
| R7.4 | Integration boundaries: Keycloak, Axiom, Neo4j, LangGraph, events | §7, §18 | Done | `src/integration/ports.ts`, `local.ts`; `src/auth/keycloak.ts` | Real adapters not built (by design) |
| R8.1 | Seven user types on one system | §8 | Done | Personas in seed; DB tests use 9 personas (local 24/24) | |
| R8.2 | A role never grants organisation access by itself | §8 | Done | DB tests "roles alone grant nothing", "expired delegation" (local) | |
| R9.1 | Public: landing, explore objectives, products, discovery, resources, sign-in | §9 | Done | page.tsx, explore/[key], sign-in | Resources are fictional illustrative examples, labelled |
| R9.2 | Workspace: overview, objectives, assessments, recommendations, roadmaps, proposals, progress, outcomes, resources, messages, account | §9 | Done | workspace/*, journey tabs | Grouped per journey rather than one page each (§9: no pages just to fill navigation) |
| R9.3 | Internal: customer selection, journeys, requirements review, proposal review, approval queue, decision history | §9 | Done | internal/*, journey Decisions tab | |
| R9.4 | Payload admin: configuration, rules, question sets, templates, engagement, decision logs, audit | §9, §14 | Partial | Collections in `src/collections/config.ts` | Decision and audit logs are in the portal schema, viewed in the journey Decisions tab, not in Payload (ownership boundary, ADR-006) |
| R10.1 | Free-text objective plus 8 starting points plus product entries (Skilljar, Gainsight CS, Staircase) | §10 | Done | Seed OBJECTIVES (8); landing product band; classifier unit test | |
| R11.1 | Configurable engine: single, multi, text, number, date, conditional, required/optional, branching, validation, unknown/NA, prev/next, save/resume, revisions, summaries, missing info, versioning | §11 | Done | discovery.ts; unit tests; DB revisions and validation tests (local) | NA is enabled per question (none seeded with NA allowed) |
| R11.2 | Education branches A/B/C, migration, retention on one engine | §11 | Done | Unit "branching" tests (local) | |
| R11.3 | No contact or commercial data at the start | §11 | Done | No contact fields in any question set | |
| R12.1 | Summary: objective, requirements, systems, constraints, success, missing, assumptions, readiness gaps; user can correct | §12 | Done | summarize(); journey Summary tab with "Correct" links | |
| R12.2 | Recommendation: pathway, why, alternatives, prerequisites, dependencies, risks, benefits, next steps | §12 | Done | recommend(); Recommendation tab | |
| R12.3 | Deterministic; labelled as seeded, not ontology-backed | §12 | Done | `source: 'seeded-deterministic'`; UI label | |
| R13.1 | 7-step decision pipeline | §13 | Done | decision.ts plus services.runDecision; unit tests | |
| R13.2 | Example rules (first visit, returning, objective selected, answer saved, incomplete, completed, proposal generated, milestone delayed, outcome verified) | §13 | Done | Seed RULES (12); unit "decide" tests; DB rule log test | |
| R13.3 | Rule attributes, including frequency and effective dates | §13 | Done | PersonalizationRules collection | |
| R13.4 | Lifecycle: draft → preview/test → publish → monitor → revise/roll back | §13, board 17 | Done | Rule console + rulesAdmin.ts; DB rule-versioning test; e2e S8 (simulate → publish → edit → roll back) and Rule console disable/enable passed in CI run 52810235854 (job `test`) |  |
| R13.5 | A rule can never override auth or approvals | §13 | Done | ALLOWED_ACTIONS; `decide(authorized:false)` → null (unit) | |
| R14.1 | Payload: objectives, question sets, journey templates, rules, content variants, engagement and channel templates | §14 | Partial | 7 collections | Journey templates are a key on the objective plus `pathways`; there is no separate collection (documented) |
| R14.2 | An admin can add an objective without a frontend rebuild | §14 | Done | All UI renders from Payload configuration | |
| R15.1 | Engagement: preferences, consent, eligibility, frequency, dedupe, suppression, delivery status | §15 | Done | Engagements table; DB tests "dedupe", "reminder sweep" (local) | |
| R16.1 | Roadmap contents | §16 | Done | buildRoadmap; unit test; Roadmap tab | |
| R16.2 | Draft proposal contents; fictional pricing labelled | §16 | Done | createDraftProposal; priceDraft unit test (fictional enforced) | |
| R16.3 | Governed approval; unauthorised users cannot approve or alter an approved quote | §16 | Done | DB tests: author, customer and unassigned approver refused; stale fingerprint refused; approved version immutable (triggers) (local) | |
| R17.1 | Workspace continuity items | §17 | Done | workspace/page.tsx | |
| R17.2 | Outcomes: metric, baseline, target, actual, period, evidence, status; demo data flagged | §17 | Done | outcomes table; outcomeProgress unit test; "Demo data" labels | |
| R18.1 | Typed Axiom interfaces (8) with local implementations | §18 | Done | ports.ts / local.ts; DB idempotency test (local) | Port contract tests are part of the unit and DB suites |
| R19.1 | Org isolation, server-side auth, resource checks, least privilege | §19 | Done | RLS plus DB tests as portal_app (local 24/24) | |
| R19.2 | Secure sessions, input validation, parameterised queries, IDOR, mass assignment, CSRF | §19 | Done | Guard 5/5, validator units, DB IDOR tests; e2e S2 negative (CSRF Origin, Origin null, 413, 415, 401) and IDOR check (21 other-org vs random-id probes, all 404 with identical bodies) passed in CI run 52810235854 (job `test`) |  |
| R19.3 | Headers and CSP; rate limits; PII minimisation; redacted logs; audit trail | §19 | Partial | next.config.mjs; rate-limit unit tests incl. trusted-proxy key test; e2e Rate limits (spoofed x-real-ip / x-forwarded-for rotated every request still hit 429) passed in CI run 52810235854 (job `test`); logRedact; audit_events DB test | HTTP security-header check is not in CI yet (UNTESTED) |
| R19.4 | Uploads handled safely | §19 | Not started | — | No uploads in scope; evidence is structured text (M0 §1) |
| R19.5 | Keycloak-compatible boundary; dev switcher impossible in production | §19 | Done | keycloak.ts; guard 5/5; CI step "Production build serves no persona sign-in": json 404, form 404, persona markup 0, in CI run 52810235854 (job `test`) | Real Keycloak not exercised (no realm) |
| R19.6 | No claim that production security is complete | §19 | Done | M0 §11, this file | |
| R20.1 | Planning artefacts (requirements, roles, sitemap, diagrams, decision flow, triggers, mapping, ERD, architecture, access matrix, threat model, milestones, research, ADRs) | §20 | Done | M0 §1–§11; docs/adr/ | |
| R20.2 | Deviations from the V3 board listed | §20, chat | Done | M0 §10 (D1–D10) | |
| R21.x | Milestones M0–M8 in order, with a report for each | §21, §28 | Done | docs/MILESTONES.md (M8 with CI counts) |  |
| R22.1 | Unit tests (branching, validation, rules, eligibility, ranking, fallback, outcomes, status transitions) | §22 | Done | local-2026-12-30-unit.txt (34 pass, 0 fail) | |
| R22.2 | DB tests (isolation, permissions, unauthorised access, RLS, persistence, rule versioning, transactions, approvals) | §22 | Done | local-2026-12-30-db.txt (24 pass, 0 fail) as portal_app | |
| R22.3 | E2E: 10 scenarios | §22, chat | Done | scripts/e2e.mjs: 29/29 checks passed in CI run 52810235854 (job `test`) (S1–S8, S1 and S2 negatives, plus 19 coverage checks); e2e-faults 3/3 |  |
| R22.4 | Accessibility (keyboard, labels, focus, SR, contrast, reduced motion, axe) | §22 | Done | axe (wcag2a/2aa/21aa) on 68 page states: 0 violations of any impact; Keyboard only, Keyboard skip link, Reduced motion checks passed in CI run 52810235854 (job `test`) | Screen-reader run by a person: UNTESTED |
| R22.5 | Desktop, tablet and mobile | §22 | Done | Responsive × reduced motion: 15 screens × desktop 1440, tablet 834, mobile 390, no overflow, no clipped text, axe clean, in CI run 52810235854 (job `test`) |  |
| R22.6 | Stable test ids; unique HTML ids | §22, chat | Done | Duplicate id / data-testid crawler on 68 page states: 0 duplicates, 0 missing critical ids, in CI run 52810235854 (job `test`) |  |
| R22.7 | Dependency audit, secret scan, security tests | §22 | Done | CI run 52810235854: `dependencies` (audit gate) success, `secrets-scan` (gitleaks) success, `static-analysis` (Semgrep) success; client bundle scan 84 files clean | Five accepted advisories expire 2027-01-31 (ADR 0003) |
| R23.1–8 | 8 demo scenarios on one engine | §23 | Done | e2e S1–S8 each passed in a browser with its persona in CI run 52810235854 (job `test`) |  |
| R24.1 | Pilot evidence measured, no invented baselines | §24 | Done | pilotMetrics(); DB test; UI "no improvement claimed" | |
| R25.1 | README, env example, Docker Compose, migrations, seed, test commands, docs, evidence, limitations | §25 | Partial | .env.example, migrations, seed, docs/evidence | README and docker-compose.yml are next |
| R25.2 | Private repo; no deploy, spend, live data or public repo | §25 | Done | github.com/dataanalystram/wigmore-portal (private) | |
| R27 | Definition of done | §27 | Partial | Rows above | Remaining: real Keycloak, header check, hosting, owners' decisions |
| R28 | Research → design → build in order; stop only for escalations | §28 | Done | M0 first; escalations listed in HANDOFF | |
| C1 | Named "Wigmore Portal" | chat | Done | Repo name; UI brand | |
| C2 | No AI slop: copy, visuals and type | chat | Done | docs/DESIGN-REVIEW.md passes 3–4 on CI screenshots |  |
| C3 | Research-backed ADRs in docs/adr with sources | chat | Done | docs/adr/0001–0004 | |
| C4 | Pinned versions respected | chat | Done | package.json; ADR 0003 | |
| C5 | Fictional labels on demo data and prices | chat | Done | `.fictional` labels; priceDraft guard (unit) | |
| C6 | RLS verified with the non-privileged role | chat | Done | DB test "portal_app is not superuser…" plus 0-row checks (local) | |
| C7 | No confidential content sent to external services | chat | Done | Research used only public queries; no customer data exists | |
| C8 | Screenshots at 1440 of key screens | chat | Done | docs/screenshots/*.png (62 files from the evidence artifact of run 52810235854) |  |
| C9 | 21st.dev and gallery adaptations recorded with licence | chat | Done | docs/THIRD-PARTY.md | Patterns only; no code copied |
| C10 | Confidence and known limits per milestone | chat | Done | docs/MILESTONES.md | |
| C11 | zod: justify or replace | chat | Done | ADR 0001; zod removed | |
