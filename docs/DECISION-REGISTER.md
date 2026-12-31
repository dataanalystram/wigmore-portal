# Decision register (leadership)

Open decisions that block a pilot or production use of the Wigmore Portal, grouped into four areas: commercial, sign-in,
privacy and consent, and operations. Each has the options, a recommendation labelled **Proposal** (this build's
suggestion, reversible), the owner, the impact if it stays undecided, and what it blocks. Gap ids (G..) refer to
`docs/WORKFLOW.md` §6; requirement rows to `docs/COVERAGE-MATRIX.md`. Updated 30 Dec 2026 (M10).

| Status | Meaning |
|---|---|
| Open | No decision yet; the prototype runs on the Proposal or a safe default |
| Default in place | The prototype enforces a safe default until decided |

## Commercial

| ID | Decision | Options | Proposal | Owner | Impact if undecided | Blocks |
|---|---|---|---|---|---|---|
| DR-C1 | Source of real packages and prices (G35) | (a) Payload `packages` as the governed price book; (b) CRM / CPQ price book through an adapter; (c) stay fictional | (a) now, (b) when a CPQ exists. Payload already versions, drafts and approves configuration | Mark with the commercial lead | Proposals stay demo-only (`priceDraft` refuses non-fictional packages); no customer pilot with prices | Real proposals, pilot pricing |
| DR-C2 | Approval authority (G30) | (a) one assigned approver (today); (b) thresholds by total, second approver above a limit; (c) per product line | (b): one approver up to a limit, approver + finance above it; the database trigger model extends to a second approval row | Mark | Any assigned approver can approve any amount | Production commercial review |
| DR-C3 | Customer declines an approved version; when a journey closes (G31, G12, G10) | (a) customer can decline → back to recommendation; (b) decline closes the journey; closure after measurement period or all milestones done | (a), and close a journey when the measurement period ends with a recorded actual | Mark | Approved versions can only be accepted; journeys never reach `closed` | Lifecycle reporting, retention clock |
| DR-C4 | AE-prepared pathway handed to the customer, and AE routing (G15) | (a) transfer the AE-desk journey to the customer organisation with consent; (b) AE shares a link, customer restarts; (c) AE assignment per customer organisation | (c) assignment model first (it also lets help requests reach the AE), then (a) with an explicit customer acceptance | Mark with Gainsight sales owners | AE work stays in the AE desk; help requests never reach an AE (recorded as suppressed: "AE routing is not configured") | AE-assisted selling, multichannel to AEs |

## Authentication

| ID | Decision | Options | Proposal | Owner | Impact if undecided | Blocks |
|---|---|---|---|---|---|---|
| DR-A1 | Keycloak realm and client for the portal (G28) | (a) the website's existing realm with a new confidential client `wigmore-portal` and realm roles `portal-*`; (b) a separate realm | (a): one identity for website and portal; the adapter (`src/auth/keycloak.ts`) and its contract tests are ready | Mark | Only development personas exist; production builds have no sign-in at all (guard tests) | Any pilot |
| DR-A2 | Source of truth for organisation membership, delegations and approver assignments | (a) portal admin screen; (b) CRM sync (crmId on organisations); (c) Keycloak groups | (b) for organisations and contacts, (a) for delegations and approver assignment (they are Wigmore-internal), never (c): a role must not grant an organisation | Mark | Memberships exist only in seed data | Pilot onboarding |
| DR-A3 | Payload admin sign-in | (a) Payload local users (today); (b) Keycloak SSO for administrators | (b) before production, with MFA in the realm | Mark | Admins use local Payload passwords | Production configuration access |

## Privacy, consent and retention

| ID | Decision | Options | Proposal | Owner | Impact if undecided | Blocks |
|---|---|---|---|---|---|---|
| DR-P1 | One cookie policy and consent cookie for website and portal | (a) shared registrable domain, `wig_consent` with `Domain=`, one policy; (b) separate portal policy and banner | (a): the portal already reads the website's format (`src/lib/consent.ts`, docs/WEBSITE-PERSONALISATION.md) | Mark (DPO) | The portal mirrors the website's policy reference and version by configuration | Behavioural personalisation in production |
| DR-P2 | Retention of behavioural events, engagement events, decision logs, engagements and audit rows (G25) | (a) per-type retention with purge jobs; (b) keep until journey closure + N months; (c) indefinite | (a): behavioural `web:*` 6 months (as the consent), engagement events and decision logs 13 months, audit 6 years; unlink on consent withdrawal | Mark (DPO) | Append-only tables grow without a purge; withdrawal stops use but keeps rows | GDPR records of processing, production |
| DR-P3 | Joining website behaviour to a signed-in person (identity stitching) | (a) never; (b) only with explicit consent at sign-in; (c) always with performance consent | (a) for now: the website id stays anonymous, the portal never reads it | Mark (DPO) | Website behaviour cannot shape the signed-in portal experience; only portal behaviour does | Cross-site personalisation |
| DR-P4 | Email channel (G29) | (a) a transactional provider for service emails only; (b) marketing automation platform; (c) preview only (today) | (a) with the existing consent preference; marketing stays out of scope until a lawful basis is documented | Mark (DPO) | Email is preview only; nothing is sent | Reminder and help-request emails |
| DR-P5 | Content of internal notifications (help-request note shown to consultants) | (a) free-text note up to 300 characters; (b) no free text, only the journey link | (a) with a privacy note at entry; notes are tenant-scoped by RLS | Mark (DPO) | Notes allowed, unreviewed | Help-request rollout |

## Operational

| ID | Decision | Options | Proposal | Owner | Impact if undecided | Blocks |
|---|---|---|---|---|---|---|
| DR-O1 | Hosting and database | (a) same hosting as the website with a managed EU Postgres; (b) separate stack | (a), EU region, `portal_app` as the only runtime role, RLS forced (as tested) | Mark | Runs only in CI and locally | Any deployment |
| DR-O2 | Workflow runtime and failure UI (G33) | (a) LangGraph behind the `WorkflowExecutor` port; (b) a job queue; (c) keep the local idempotent executor | (c) for the pilot, (a) when Axiom workflows exist; contract tests define idempotency and retry | Mark with the Axiom owner | No recoverable failure state shown to users | Real workflows |
| DR-O3 | Who may publish personalisation rules and engagement templates | (a) any experience administrator (today); (b) two-person review for publish; (c) publish windows | (b): draft → simulate → second administrator publishes; the preview already shows condition-by-condition reasons | Mark | One administrator can publish a rule that reaches all customers (authorisation is never affected) | Production rule management |
| DR-O4 | Consultant sign-off before submission (G11) | (a) mandatory; (b) optional; (c) only when evidence needs validation | (c) | Mark | Customers can submit with unknowns (flagged "needs validation") | Commercial quality gate |
| DR-O5 | Help requests from prospects with no delegated consultant (G16) | (a) a shared Wigmore queue; (b) route to the AE (needs DR-C4); (c) email to a team inbox | (a): a queue membership on the internal organisation; today the request is recorded and the internal notice is suppressed with "no authorised recipient" | Mark | Prospects' help requests reach nobody (the customer is told it was recorded) | Prospect support |
| DR-O6 | Monitoring of decisions and engagement | (a) the evidence view only (today); (b) alerts on rule error rates / sudden reach changes | (a) for the pilot, (b) before general availability | Mark | Faulty rules are found by people, not alerts | General availability |

## M11: conversation, outcome verification, evidence, human workflows

| ID | Decision | Options | Proposal | Owner | Impact if undecided | Blocks |
|---|---|---|---|---|---|---|
| DR-M11-1 | How the conversation reads free-text answers | (a) deterministic matching (today: exact label/value/number, word overlap, commas and "and"; ambiguous → confirm or pick); (b) a language model behind a port | (a). It never guesses: a partial or tied match asks the person, and every answer passes the same `validateAnswer` as the form, on the client and on the server (`src/engine/conversation.ts`) | Product owner | Typed replies the rules do not recognise are asked back, so the conversation can need more taps than the form | Nothing in the pilot |
| DR-M11-2 | Who may verify an outcome | (a) an assigned approver or a delegated consultant of the organisation who recorded or evidenced no version of it (today, enforced in `db/portal/006`); (b) a named customer-side owner as a second signature; (c) an independent Wigmore reviewer | (a), with (b) as an option per outcome once ownership is agreed | Product owner with delivery lead | Verification rests on Wigmore-side reviewers only | Customer-facing "verified" claims |
| DR-M11-3 | What the engagement-to-outcome report may claim | (a) observed association with stated denominators (today); (b) controlled comparison (holdout) before any attribution | (a) until a holdout exists; the screen says "Observed association, not causal attribution" | Product owner | Numbers must not be quoted as impact | Any ROI statement |
| DR-M11-4 | Assigned-action routing and due dates ("Demonstration routing") | (a) from existing memberships with fixed offsets (today: help request and discovery review → delegated consultants, 2 and 3 days; commercial review → assigned approvers except the author, 2 days; outcome verification → approvers and delegated consultants who did not record the result, 5 days); (b) a queue and SLA model per team; (c) the CRM's account team | (a) for the demo, labelled on screen; replace with (b) | Product owner with delivery lead | Due dates are placeholders; prospects without a delegate get no action (see DR-O5) | Operational use of the actions view |
| DR-M11-5 | How Payload's admin JSON editors load under the admin CSP | (a) self-host the Monaco copy already installed with Payload (`scripts/vendor-monaco.mjs` → `/vendor/monaco/vs`, admin provider `MonacoLocal`), CSP stays `script-src 'self'` plus `worker-src 'self' blob:` (today); (b) allow `cdn.jsdelivr.net` in the admin CSP; (c) no JSON editing in the admin | (a): no third-party origin in the admin, the version is the lockfile's | Delivery lead | JSON fields (conditions, actions, visibleWhen) stay on a loading placeholder | Admin configuration without code changes |
| DR-M11-6 | Website personalisation across the public site and the portal | (a) local demo only (`/demo/website`, today): same `wig_consent` cookie and `/track` contract, anonymous id in process memory, approved Payload variants, generic fallback; (b) a shared consent cookie and event store across the site and the portal domain | (a) until the DPO decides on one cookie policy and domain (WEBSITE-PERSONALISATION §5) | Mark (DPO) with product owner | No behaviour-based content on the public site | Any production use of website behaviour |
