# Wigmore Portal: M0 pre-build checkpoint

Status labels follow the site convention: **Confirmed** (the workshop owner or the product owner said it, or a test or the code proves it), **Proposal** (this build's choice, reversible), **Requires Mark** (open decision for an owner).

Inputs, in priority order: the product owner's master build prompt (30 Dec 2026), the V3 planning board (18 tabs, read from the existing Wigmore website repo (private)), the distilled workshop / Dec 14 brainstorm / reference-doc notes, and the live website code (the existing Wigmore website repo (private), read-only).

The board is the reference design. Every place this build differs from it is listed in section 10.

---

## 1. Product requirements and scope

**Problem.** Consulting sales today means a contact form, repeated discovery meetings, a slow proposal and a handover into delivery. Customers explain their requirements several times. Nobody can trace why a recommendation or price was given.

**What we build (prototype).** One portal that starts from *"What would you like to achieve today?"*. It runs adaptive discovery from versioned configuration, summarises requirements and gaps, recommends a pathway with explainable logic, builds a roadmap and a governed **draft** proposal, and then carries the same journey into delivery and outcome evidence. It serves customers, prospects, Gainsight AEs, Wigmore consultants, partners, commercial approvers and experience administrators, each through permissions. (Board 01 and 04.)

**Definition of done:** master prompt section 27. Release gate (board 11): two contrasting objectives on one engine, cross-tenant access fails safely, a draft quote needs approval, a failed workflow does not duplicate actions, and an internal pilot provides evidence.

**In scope:** the eight demo scenarios (prompt section 23) on one engine. That covers education with three branches, CS migration, retention, a general outcome-to-data question set, deterministic decisioning with decision logs, governed proposals, a workspace with milestones and outcomes, portal and internal channels, an email preview adapter, Keycloak-compatible auth with a dev persona switcher, and Postgres RLS.

**Out of scope (board 14 "Defer"):** a new CDP, agent frameworks, full marketing automation, private LLM hosting, a real email provider, real Neo4j/Axiom/LangGraph calls, real pricing, production deploy, live customer data, a visual rule language, and file uploads. Evidence is recorded as structured references, with no binary upload in the prototype.

## 2. Research findings

### 2.1 Enterprise patterns (board 02, prompt section 5)

| Source | Pattern observed | What we take | What we leave |
|---|---|---|---|
| Microsoft Assessments (learn.microsoft.com/en-us/assessments) | Guided assessment, then scored recommendations and a saved, resumable result | One question at a time, progress, resume, recommendation tied to answers | Scoring opaque to the user |
| SAP Digital Discovery Assessment (learning.sap.com) | Business requirements map to solution scope | The summary groups requirements, systems, constraints and success criteria before any recommendation | Product-first catalogue |
| Adobe Journey Optimizer decisioning (experienceleague.adobe.com) | Offer eligibility, then ranking, then a fallback offer | Our pipeline is authorize, resolve, eligibility, rank, select/fallback, deliver, log | Real-time profile store |
| Oracle guided selling / CPQ | Configuration constrains price; approvals on discount | Pricing is computed from configured (fictional) package lines; approval is required before any version is binding | Full CPQ rules engine |
| Gainsight PX ([Engagement scheduler](https://support.gainsight.com/docs/engagement-scheduler), [qualification scope](https://support.gainsight.com/docs/in-app-engagement-qualification-scope), [best practices](https://support.gainsight.com/docs/best-practices-for-in-app-engagements)) | Audience (who), content (what), qualification scope (when: only once, once per visit, intervals), date range, global throttling (Gainsight suggests at most four a week; ignore throttling for onboarding) | Rule fields: eligibility, frequency `{cap, windowHours}`, effective from/to; engagement dedupe key | Event-volume analytics |
| Gainsight Journey Orchestrator ([JO + PX](https://support.gainsight.com/docs/trigger-px-in-app-engagements-from-journey-orchestrator)) | Programs triggered by events; conditional waits on "engagement viewed/completed" | Triggers are journey events; engagement status (queued, delivered, suppressed) is recorded and can be a condition | Multi-step program canvas |
| Pendo ([ordering and throttling](https://support.pendo.io/hc/en-us/articles/360031864452), [segments](https://support.pendo.io/hc/en-us/articles/360031862532)) | Guides in a fixed order; if the next is not eligible the next available one takes its place; segment rules target guides | Deterministic priority with tie-break; the next eligible rule wins; segments become `eligibility` (roles, stages, org kind) | Visual designer overlay |
| Dock digital sales room ([mutual action plan](https://www.dock.us/features/mutual-action-plan)) | One shared room: overview, plan, resources, pricing proposal; milestones with owners and dates | The journey page is the shared room: summary, recommendation, roadmap, proposal and delivery tabs; milestones have owner side and due date | Anonymous buyer editing |
| Trumpet customer workspaces | Personalised pods per buyer stage | Stage-aware next action at the top of the workspace | Page-builder |

Not opened in this session: Trumpet's own site, Oracle CPQ docs. The rows above for those two rely on prior knowledge and are marked as such for review.

### 2.2 Open-source references (licences)

| Repo | Licence | Decision |
|---|---|---|
| payloadcms/payload | MIT | **Use** (same 3.90.2 as the site) |
| surveyjs/survey-library | MIT (core library; the Creator UI is commercial) | Not used. The board 02 rule says "evaluate SurveyJS only if existing forms cannot support branching". Our renderer is ~200 lines over Payload config, so a dependency is not justified. |
| rjsf-team/react-jsonschema-form | Apache-2.0 | Not used. JSON Schema is not a natural fit for per-question purpose, sensitivity and ontology metadata. |
| apache/unomi | Apache-2.0 | Pattern only: profile, then segment, then rule, then action. No CDP (board 14). |
| growthbook/growthbook | MIT (core) | Pattern only: feature rules with priority and fallback. |
| o2sdev/openselfservice | MIT | Pattern only: customer self-service portal layered over existing systems. |
| shadcn-ui/ui | MIT | Pattern only. No Tailwind in the site, so components are not copied. |
| assistant-ui/assistant-ui | MIT | Not used. No chat in scope. |
| xyflow/xyflow | MIT | Not used. The roadmap is a table and stage rail; no graph editor is needed. |
| novuhq/novu | MIT | Pattern only: one notification model, channel adapters, preferences, dedupe. |

Licences are recorded from each project's published licence; no code was copied from any of them.

### 2.3 Visual design research (prompt section 6)

Official sources were verified with a web search on 30 Dec 2026: inspora.design (curated visual archive), affectui.com (React UI for agent products; 75 MIT items, the rest paid), horizonx.so, landdding.com (daily landing-page gallery), bencho.dev (interactive React micro-interactions), 60fps.design (frame-by-frame motion recordings), boardui.com (React dashboard system, MIT free tier on GitHub), transitions.dev (66 UI transitions), designeer.xyz (curated index), vibrant.design, stylemoth.com, recent.design (daily curation), 21st.dev (community components; licence set per component, mostly MIT) and the GSAP showcase.

| Pattern | Source | How it is used |
|---|---|---|
| Stepper progress ("check pops, then the line fills") | transitions.dev, Stepper progress | Discovery progress rail; the fill is CSS only, instant with reduced motion |
| Skeleton to content cross-fade | transitions.dev, Skeleton loader and reveal | `loading.tsx` skeletons on workspace routes |
| Sliding tab indicator | transitions.dev, Tabs sliding | Journey tabs; the indicator is a CSS transform on the active link |
| Toast rises with fade | transitions.dev, Toast open/close | Save confirmations (`role=status`) |
| Button loading, width locked | transitions.dev, Button loading | Save / Submit / Approve buttons keep their width while pending |
| Focus ring, keyboard only | transitions.dev, Focus ring | `:focus-visible` accent ring (already the site rule) |
| Approval inbox: rows unfold to context with Approve / Reject | affectUI, Agent Inbox | Commercial approval queue |
| Calm two-line status cards with one strip | BoardUI cards; affectUI health card | Workspace overview cards: label, value, one-line context |
| Data table filter/sort | BoardUI Data table | Internal customer selection list (plain accessible table) |
| Restraint: 1px line grids, mono uppercase meta | Existing Wigmore site | Kept as the base language |

Avoided, per prompt section 6: gradients beyond the site's single hero glow, glassmorphism (the sticky header blur is the only exception, inherited from the site), bento grids, decorative icons and AI illustrations. No code was copied from the galleries. The paid affectUI and BoardUI items were only viewed on their marketing pages.

## 3. Reuse assessment (prompt section 4)

| Existing in the site | Reused how | Status |
|---|---|---|
| Stack: Next 16.4.5, Payload 3.90.2, React 19.2.6, TS 5.7.3, Postgres 17, jose 6.2.15, Node 22, npm ci | Same exact versions; the lockfile is seeded from the site's | Confirmed (code) |
| Token CSS `styles.css` (bg #0a0a0a…, accent #4f8cff, Inter + mono eyebrows, 6px radius, line grids) | Same tokens, copied verbatim; portal tokens added (surfaces, status colours, motion) | Confirmed |
| `src/access/roles.ts` (`hasRole`, `isStaff`) | Same helper shape for Payload admin roles | Confirmed |
| `src/fields/identifiers.ts` (localId, crmId, externalId, externalSource; staff-read) | Same identifier fields on `portal.organizations` (crm_id, external_id, external_source) and on Payload config docs (`ontologyRef`) | Confirmed |
| `src/governance/uuidv7.ts` | Copied; used for correlation ids | Confirmed |
| `src/governance/wigmoreId.ts` (OIDC code + PKCE S256, sealed flow cookie, JWKS/iss/aud/nonce, A256GCM session with refresh every 5 min, roles from Keycloak, off unless configured) | Mirrored as `src/auth/keycloak.ts` with client `wigmore-portal` and realm roles `portal-*` | Confirmed pattern; real realm **Requires Mark** |
| `src/lib/logRedact.ts` (pino logMethod scrub) | Copied; wired into Payload's logger | Confirmed |
| `src/lib/publicRateLimit.ts` (in-memory limiter, salted IP hash) | Copied; used on sign-in, answers, approvals | Confirmed |
| `src/analytics` first-party store (SQL-only writes, consent gated) | Same principle: portal journey events are written by SQL only. They are service events with no browser id and no cookie, so the site's consent cookie does not gate them. Marketing email requires recorded consent. | Proposal |
| Consent model (DPC: silence is not consent, per purpose) | Engagement policy: `transactional` is always allowed, `service` needs a preference, `marketing` needs explicit consent (none seeded) | Proposal; DPO **Requires Mark** |
| `src/trust` approvals (fingerprint, reviewer ≠ author) | Same rule on proposals: a SHA-256 fingerprint of the version body; approver ≠ version author; enforced in the app **and** by a DB trigger | Confirmed pattern |
| Business collections (Companies, People, Products, Outcomes, Relationships) | Not duplicated. Portal organisations carry `crm_id`/`external_id` to link to the site's Companies later; objectives carry `ontologyRef` | Proposal |
| CI (gitleaks, audit gate, Semgrep rulesets, tsc, migrate-verified, test scripts, next build, bundle scan) | Same jobs and pins | Confirmed |
| Security headers (nosniff, HSTS, XFO, Permissions-Policy, CSP) | Same set; the portal **enforces** its CSP (the site's is report-only) | Proposal |
| Docker | The site has `docker-compose.local.yml`; the portal ships `docker-compose.yml` (Postgres 17 only) | Confirmed |
| HubSpot | No HubSpot client exists in the site; it has the vendor-neutral `crmId` only (Mark, 30 Oct). The portal makes no CRM calls. | Confirmed |

**Genuinely new:** the discovery engine, decisioning, recommendations, roadmap/proposal workflow, workspace, portal RLS schema and internal queues.
**Kept outside:** the Neo4j ontology, real workflow runtime and real email.

## 4. Experience design

### 4.1 Roles and journeys (board 03, 04)

| Persona (fictional) | Role | Organisation access | Experience |
|---|---|---|---|
| Priya Nair | prospect | Northwind Learning (prospect) | Objective-first entry, then education discovery (no LMS), recommendation, draft proposal |
| Sam Okafor | customer | Contoso Analytics (Skilljar customer) | A returning user who is offered "Continue assessment"; Skilljar optimisation |
| Mara Lindqvist | customer | Fabrikam Health | CS platform migration discovery |
| Theo Brandt | customer | Tailspin Software | Retention discovery; delivery workspace with milestones and outcome evidence |
| Alex Romero | gainsight_ae | Gainsight AE desk (internal sandbox org) | AE-language catalogue; prepares a pathway in the AE desk |
| Cora Diaz | consultant | Contoso only, by time-limited delegation | Works on behalf of Contoso; validates answers; cannot see other customers |
| Pat Mensah | partner | One explicitly granted journey at Fabrikam | Sees only that journey |
| Avery Chen | approver | Assigned to Contoso and Northwind | Approval queue; approves or rejects versions; cannot approve their own |
| Ezra Quinn | experience_admin | No customer organisations | Rule console, simulation with synthetic context, publish, roll back; Payload admin |

### 4.2 Sitemap (board 03)

```mermaid
flowchart LR
  classDef pub fill:#141414,stroke:#4f8cff,color:#ededed
  classDef ws fill:#141414,stroke:#3fb68b,color:#ededed
  classDef int fill:#141414,stroke:#e0a84f,color:#ededed
  classDef adm fill:#141414,stroke:#9a9a9a,color:#ededed
  L["/ Entry: What would you like to achieve?"]:::pub --> E["/explore/:objective"]:::pub
  L --> S["/sign-in"]:::pub
  S --> W["/workspace Overview"]:::ws
  W --> J["/workspace/journeys/:id<br/>Summary · Recommendation · Roadmap · Proposal · Delivery · Activity"]:::ws
  J --> D["/workspace/journeys/:id/discover"]:::ws
  W --> M["/workspace/messages"]:::ws
  W --> A["/workspace/account"]:::ws
  W --> I["/internal Authorized customers"]:::int
  I --> Q["/internal/approvals"]:::int
  Q --> P["/internal/proposals/:id"]:::int
  I --> R["/internal/rules Simulate · Publish · Roll back"]:::adm
  R --> PA["/admin Payload"]:::adm
```

Blue is public, green is the signed-in customer workspace, amber is internal, and grey is administration. Navigation shows only the areas the actor's role and grants allow (board 03: "Navigation stays stable; the experience changes with context").

### 4.3 Adaptive discovery (board 05, 16)

```mermaid
flowchart TD
  classDef q fill:#141414,stroke:#4f8cff,color:#ededed
  classDef b fill:#141414,stroke:#3fb68b,color:#ededed
  classDef r fill:#141414,stroke:#e0a84f,color:#ededed
  O["Objective: Improve customer education"]:::q --> Q1{"Do you already have a learning platform?"}:::q
  Q1 -->|No| A1["How do you train customers today? · audiences · content readiness · scale"]:::b
  Q1 -->|Skilljar| B1["What is not working? · completion rate · integrations · configuration"]:::b
  Q1 -->|Other| C1["Which platform and why change? · content volume · data to migrate · dependencies"]:::b
  Q1 -->|Unknown| U["Stays unknown, then consultant review"]:::r
  A1 --> G["Common: success metric, baseline, target · systems · blockers · target date"]:::q
  B1 --> G
  C1 --> G
  G --> SUM["Discovery summary: requirements · systems · constraints · success criteria · missing · assumptions · readiness gaps"]:::r
```

The same engine serves CS migration: source platform, then destination known or unknown, then data scope, workflows, integrations and deadline. Retention follows the same pattern: churn baseline, segments, visibility, adoption signals and available evidence. A general set implements board 08 directly. Each question carries `qid`, `prompt`, `reason` (shown to the user), `type`, `options`, `required`, `allowUnknown`/`allowNA`, `visibleWhen`, `validation`, `sensitivity`, `retention`, `ontologyField`, `decision` and `summaryGroup`. Question sets are versioned; a journey pins `question_set_key@version`.

### 4.4 Personalisation decision flow (board 06, prompt section 13)

```mermaid
flowchart LR
  classDef s fill:#141414,stroke:#4f8cff,color:#ededed
  classDef g fill:#141414,stroke:#e05f5f,color:#ededed
  T["Trigger: journey event"]:::s --> A1["1 Authorize: session + memberships; outside scope, reject"]:::g
  A1 --> A2["2 Resolve permitted context: org, journey, stage, answers, preferences"]:::s
  A2 --> A3["3 Eligibility: published, effective dates, trigger, audience, conditions, frequency cap"]:::s
  A3 --> A4["4 Rank: priority desc, then specificity desc, then ruleId asc"]:::s
  A4 --> A5["5 Select, or the rule's fallback, or the neutral default"]:::s
  A5 --> A6["6 Deliver: portal / internal / email-preview adapter"]:::s
  A6 --> A7["7 Decision log: rule id + version, reason, correlation id"]:::s
```

Red marks the security gate. Rules can only choose among whitelisted action types (show next action, show content, notify reviewer, show corrective action, show evidence). An action never grants access: every rendered target is re-checked by the access layer. Delivery happens only after selection (board 06 takeaway).

### 4.5 Trigger and action examples (board 07, 15, 17)

| Rule id | Trigger (event) | Condition | Action | Fallback | Frequency |
|---|---|---|---|---|---|
| `first-visit-objective-picker` | `portal_visit` | no active authorised journey | Show objective picker | Neutral default | none |
| `resume-assessment` | `portal_visit` | journey in discovery, incomplete | "Continue assessment" | Neutral default | — |
| `skilljar-optimisation-guide` | `answer_saved` | `lms_status = skilljar` | Show the Skilljar optimisation guide | "Which learning platform do you use?" | once per journey |
| `discovery-complete-recommend` | `discovery_completed` | required answers confirmed | Show recommendation + missing info | Route to consultant | — |
| `proposal-review-notify` | `proposal_submitted` | an assigned approver exists | Internal notification to the approver | none | dedupe by proposal version |
| `milestone-delayed-corrective` | `milestone_delayed` | delay ≥ 1 day | Show corrective action + notify the consultant | — | 1 per milestone per 24 h |
| `outcome-verified-evidence` | `outcome_recorded` | actual present | Show evidence vs target | — | — |
| `resume-reminder-email` | `portal_visit` (internal sweep) | incomplete > 3 days, `service` preference on | Email (preview adapter) | Suppress | 1 per journey per 7 days |
| `ae-service-catalogue` | `portal_visit` | role = gainsight_ae | AE-language catalogue content | Default catalogue | — |

### 4.6 Objective-to-data mapping (board 08)

| Question | Business data | Decision it feeds | Sensitivity |
|---|---|---|---|
| What do you want to achieve? | objective type + description | route to candidate question set / workflow | internal |
| How do you measure success? | metric, baseline, target, unit | evaluate value; seed outcome record | internal |
| What systems do you have? | technology context (LMS, CS platform, CRM) | dependencies; pathway eligibility | internal |
| What is preventing progress? | constraint / risk | next step; risks in roadmap | internal |
| When is it needed? | target date + urgency | milestone plan | internal |
| Learner audiences / volume | audience segments, scale | sizing; package lines | internal |

There are no contact fields in discovery. Identity comes from sign-in only (Mark: "start with what are you trying to achieve, not name/email/company").

### 4.7 Wireframes to screens (board 10)

Screens 01–04 map to `/`, `/workspace/journeys/:id/discover`, the journey's Recommendation/Roadmap tabs, and `/workspace`. The error states from board 10 are implemented as explicit UI:

- unknown answer: an "I don't know" chip that stays unknown in the summary
- expired session: back to sign-in with a return path
- missing permission: a uniform "not available" page (404, no existence leak)
- unavailable recommendation: "insufficient evidence", then consultant review

The commercial rule "draft estimate clearly marked" becomes a persistent `FICTIONAL DEMO PRICING` label.

## 5. Architecture (board 09) and ADRs

```mermaid
flowchart TB
  classDef ui fill:#141414,stroke:#4f8cff,color:#ededed
  classDef core fill:#141414,stroke:#3fb68b,color:#ededed
  classDef ext fill:#141414,stroke:#9a9a9a,color:#ededed,stroke-dasharray:4 3
  UI["Next.js App Router pages<br/>(server components)"]:::ui --> API["Experience API: /portal-api/* route handlers<br/>zod validation · Origin check · rate limit"]:::core
  UI --> ACC["Access layer: resolveActor()"]:::core
  API --> ACC
  ACC --> REPO["Repositories: withActor(tx): SET LOCAL portal.org_ids / journey_ids<br/>role portal_app (no BYPASSRLS)"]:::core
  REPO --> PG[("Postgres 17<br/>schema portal (RLS)")]:::core
  API --> ENG["Engine (pure TS): discovery · decision · recommend · commercial · outcomes"]:::core
  ENG --> CFG["Payload Local API (overrideAccess:false)<br/>objectives · question sets · pathways · rules · content · engagements · packages"]:::core
  CFG --> PGP[("Postgres 17<br/>schema public (Payload)")]:::core
  ENG -.-> AX["Axiom ports: classify · resolveContext · evaluateOntology · recommend · selectWorkflow · execute · status · evidence<br/>local deterministic adapters today"]:::ext
  AX -.-> N4J["Neo4j / Rosetta (later)"]:::ext
  AX -.-> LG["LangGraph runtime (later)"]:::ext
  ACC -.-> KC["Keycloak OIDC client wigmore-portal (later; adapter built)"]:::ext
```

ADRs are in `docs/DECISIONS.md` (ADR-001 to ADR-010). In summary:

- the same stack versions as the site
- token CSS with no Tailwind (deviation from prompt section 7, justified)
- native accessible elements, no Radix
- one motion system: CSS + View Transitions, with no Motion/GSAP/Lenis
- zod 3.25.76 pinned to the site's lockfile
- Payload owns configuration while tenant data lives in a separate `portal` schema with RLS through the non-privileged `portal_app` role
- deterministic engine behind Axiom ports
- Keycloak-compatible auth with a build-time-gated dev persona switcher
- engagement adapters with email as a preview only
- hand-written portal SQL migrations verified like `ci/migrate-verified.sh`

## 6. Data model / ERD

```mermaid
erDiagram
  organizations ||--o{ memberships : has
  principals ||--o{ memberships : holds
  principals ||--o{ journey_grants : "partner grant"
  organizations ||--o{ journeys : owns
  journeys ||--o{ journey_grants : scoped
  journeys ||--o{ answers : has
  answers ||--o{ answer_revisions : "append-only"
  journeys ||--o{ journey_events : emits
  journeys ||--o{ decision_logs : explains
  journeys ||--o| recommendations : produces
  journeys ||--o| roadmaps : plans
  journeys ||--o{ proposals : prices
  proposals ||--o{ proposal_versions : versions
  proposal_versions ||--o{ approvals : decided
  journeys ||--o{ milestones : delivers
  journeys ||--o{ outcomes : measures
  journeys ||--o{ engagements : engages
  organizations ||--o{ audit_events : audited
```

Every tenant table carries `org_id` (denormalised for RLS). Rows are scoped by `org_id = ANY(portal.current_org_ids())`, with partner rows scoped by `journey_id = ANY(portal.current_journey_ids())`. With no settings the result is empty (fail closed). `answer_revisions`, `journey_events`, `decision_logs`, `approvals` and `audit_events` are append-only: `portal_app` has no UPDATE/DELETE grant. An approved `proposal_versions` row is immutable by trigger. The approval trigger rejects approver = version author and rejects a fingerprint mismatch.

Payload (schema `public`): `users`, `objectives`, `question-sets`, `pathways`, `personalization-rules` (drafts + versions; `ruleVersion` increments on publish), `content-variants`, `engagement-templates`, `packages` (`fictional` is always true).

## 7. Access matrix (role × resource × action)

"Own org" means an active membership; "delegated" means a consultant membership with `expires_at` in the future; "assigned" means an approver membership. A role alone grants **no** organisation (prompt section 8).

| Resource / action | prospect / customer | gainsight_ae | consultant | partner | approver | experience_admin |
|---|---|---|---|---|---|---|
| Public explore | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create journey | own org | AE desk org | delegated org | ✗ | ✗ | ✗ |
| Read journey / answers | own org | AE desk org | delegated org | granted journey only | assigned org (read) | ✗ |
| Save answers | own org | AE desk org | delegated org | granted journey | ✗ | ✗ |
| Generate recommendation / roadmap / draft | own org | AE desk org | delegated org | ✗ | ✗ | ✗ |
| Submit proposal for review | own org | AE desk org | delegated org | ✗ | ✗ | ✗ |
| Approve / reject proposal version | ✗ | ✗ | ✗ | ✗ | assigned org, not own version | ✗ |
| Edit an approved version | ✗ (all roles; DB trigger) | ✗ | ✗ | ✗ | ✗ | ✗ |
| Update milestone / record outcome | read | read | delegated org | ✗ | ✗ | ✗ |
| Decision log (journey) | own org | AE desk | delegated | granted journey | assigned | ✗ |
| Rules: simulate / publish / roll back | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (synthetic context only) |
| Payload admin | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ |

## 8. Focused threat model (board 18)

| Threat | Control | Test |
|---|---|---|
| IDOR: change the journey id in a URL or body | Repository reads go through RLS-scoped tx; not found and not allowed give the same 404; a sanitised `audit_events` row with result `denied` | DB test + E2E "unauthorized access" |
| Cross-tenant read via a bug in an app filter | RLS as `portal_app`, FORCE RLS; empty settings return no rows | DB test as `portal_app` |
| Mass assignment (`org_id`, `status`, `approved`) | zod `.strict()` schemas; server sets org/actor; the status machine is server-only | Unit + DB |
| Self-approval / approver of another org / altering an approved quote | App check + DB trigger (approver ≠ author, fingerprint match) + immutability trigger | DB + E2E |
| CSRF | Mutations only at `/portal-api/*` POST with `Origin` = configured origin and `content-type: application/json`; SameSite=Lax httpOnly cookie | Guard test |
| Session theft / forgery | A256GCM sealed cookie, httpOnly, Secure on https, 8 h max; Keycloak refresh every 5 min (adapter) | Unit |
| Dev persona switcher in production | Build-time constant; `next.config.mjs` throws if enabled with `PORTAL_ENV=production`; the route 404s unless the build constant is set | Guard test + bundle scan |
| Rule overrides security | Rules pick from whitelisted actions; the engine receives only an already-authorised context; targets are re-authorised on render | Unit |
| PII in logs | `logRedact` in Payload's logger; no answers in error messages; audit rows hold ids, not values | Review + bundle scan |
| Brute force / flooding | `publicRateLimit` on sign-in, answers, approvals | Unit |
| Secrets in bundle or Git | gitleaks, client-bundle scan, `.env.example` only | CI |
| Repeat / duplicate actions (board 18 recovery) | Engagement `dedupe_key` UNIQUE; workflow `idempotency_key` UNIQUE; approval UNIQUE(version, approver) | DB |

Neo4j records are **not** protected by Postgres RLS. The ontology port receives only an already-authorised context (prompt section 19).

## 9. Milestone plan and acceptance

| M | Scope | Acceptance |
|---|---|---|
| M0 | This checkpoint + ADRs | Reviewed docs in repo |
| M1 | Shell, tokens, nav, auth boundary (dev personas + Keycloak adapter), roles, org context, RLS schema | tsc; guard test; RLS DB test as `portal_app` |
| M2 | Payload collections + seeded fictional config | migrations verified; seed idempotent |
| M3 | Question renderer, branching, validation, save/resume, revisions, summary | unit (branching, validation) + DB (persistence) |
| M4 | Rules, eligibility, ranking, fallback, decision logs, admin simulation | unit (rules, ranking, fallback) + DB (rule versioning) |
| M5 | Recommendation, roadmap, draft proposal, review/approval | unit (status transitions) + DB (approval restrictions) |
| M6 | Workspace, milestones, engagements, next actions, outcomes | unit (outcome maths) |
| M7 | Axiom/Keycloak/Neo4j/workflow ports + contract tests | contract tests on the local adapters |
| M8 | Playwright E2E (10 scenarios), axe, 3 breakpoints, reduced motion, id/test-id crawler, CI green | CI run on GitHub |

The board 11 eight-week plan is indicative. This prototype compresses it, and the board's gates (security owner, ontology owner) remain open below.

## 10. Deviations from the V3 board (explicit)

| # | Board says | This build | Why |
|---|---|---|---|
| D1 | Tab 09: "Axiom decision layer evaluates objective and selects workflow" | Local deterministic adapters behind typed Axiom ports; every result is labelled `source: seeded-deterministic` | Axiom/ontology are not available. Prompt section 12: never present seeded results as ontology-backed. |
| D2 | Tab 09: "Workflow runtime: LangGraph / agreed runtime" | In-process `LocalWorkflowExecutor` with idempotency keys; no LangGraph | Prompt section 18 forbids premature distributed systems |
| D3 | Tab 03: "Payload administration: questions · templates · rules · content · **preview**" | Preview/simulation lives in the portal's `/internal/rules`; editing stays in Payload admin | Simulation needs the engine and synthetic contexts; it reads Payload config and writes only through Payload |
| D4 | Tab 13: content variants "New LMS guide / Skilljar optimization guide" | Implemented as named; also an AE-language variant (brainstorm: "use AE language") | Scenario 5 |
| D5 | Tab 02: "Keep Neo4j direction" | No Neo4j in the prototype; `ontologyRef` placeholders on objectives/questions | Prompt section 7: don't implement a separate ontology |
| D6 | Tab 15: email "send permitted transactional reminder" | Email adapter writes a **preview** record only; no provider | Prompt section 15 |
| D7 | Tab 10: "High-fidelity branding follows once flow is agreed" | The prototype ships the high-fidelity token design now | Prompt sections 6 and 27 require a premium design in the prototype; the flow still matches the wireframes |
| D8 | Tab 11: Gate 0 "approve journeys, questions, mappings and security" before build | Built straight after this checkpoint, as instructed (prompt section 28: "continue without unnecessary confirmations") | The open owner approvals are listed in section 11 and nothing is deployed |
| D9 | Tab 04 step 6: "Authorized person approves quote" | Approval needs an assigned approver ≠ author; the customer's own acceptance of an approved proposal is shown as "Accept" (recorded as a journey event), not a contract | No binding commitment in a prototype |
| D10 | Tab 12: baseline consultant minutes | The portal records timestamps (discovery duration, proposal prep time, revisions) in `journey_events`; there are **no** baseline values | Prompt section 24: establish real baselines first |

## 11. Assumptions and open decisions

Assumptions (Proposal):

1. Organisations and memberships live in the portal schema until Keycloak organisations or the CRM become the source.
2. One approver suffices for the demo; multi-level approval is configurable later.
3. EUR for fictional pricing.
4. Journey events are service processing (contract / pre-contract), not analytics, so no consent banner gate applies. **Requires Mark (DPO).**

Open decisions (**Requires Mark** / owners on board 14):

- (a) Keycloak realm/client `wigmore-portal`, role names and organisation claims.
- (b) Ontology owner: objective types, entity names and the workflow contract.
- (c) Commercial owner: real packages and price boundaries; the approval authority matrix.
- (d) DPO: retention periods per question `retention` class (today: "until-journey-closed", purge job not built), and email consent wording.
- (e) First and second objectives for the internal pilot (proposal: education and CS migration, per board 16).
- (f) Hosting. No deploy is planned.
