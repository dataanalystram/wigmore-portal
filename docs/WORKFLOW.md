# Wigmore Portal: end-to-end workflow

From a customer's objective to a measured outcome, step by step: who acts, what must be true to enter and leave each
step, the states and transitions, what is written, what is audited, who may do it, the error and empty states, and the
screen, route and `data-testid` each step maps to. Then the hand-offs between personas, the state machines, and a gap
table that checks every step against the master build prompt (§ numbers), the captured workshop and brainstorm notes,
and the V3 planning board (tab numbers).

Labels: **Confirmed** (the prompt, the workshop owner or the board says it, or code plus a CI test proves it),
**Proposal** (this build's choice, reversible), **Requires Mark** (needs a decision from the workshop owner).
Evidence names the test that exercises the step. A row counts as tested only when that test passed in a cited CI
run (see `docs/MILESTONES.md`).

All organisations, people, prices and results in this document and the seed are fictional.

## 1. The workflow at a glance

```mermaid
flowchart LR
  classDef cust fill:#0f2a1f,stroke:#3fb68b,color:#ededed
  classDef wig fill:#0f1a2e,stroke:#4f8cff,color:#ededed
  classDef gov fill:#2e220f,stroke:#e0a84f,color:#ededed
  A[1 Objective entry]:::cust --> B[2 Adaptive discovery]:::cust --> C[3 Summary and corrections]:::cust --> D[4 Recommendation]:::wig
  D --> E[5 Roadmap]:::wig --> F[6 Governed draft proposal]:::cust --> G{7 Commercial review}:::gov
  G -- approve --> H[8 Customer acceptance]:::cust --> I[9 Workspace delivery]:::wig --> J[10 Outcome measurement]:::cust
  G -- return for changes --> F
  G -- decline --> D
  F -- withdraw --> D
```

Green: the customer side acts (prospect, customer, partner within a grant, or a Wigmore person working on their
behalf). Blue: Wigmore's engine or delivery team produces it. Amber: governed commercial step.

Worked example (board 04, fictional): a customer wants faster onboarding → answers that training today is CSM calls
→ gets "Launch a customer academy on Skilljar" with a 4-stage roadmap → drafts and submits a proposal → the assigned
approver approves version 1 → the customer accepts → milestones are created from the roadmap → the consultant
completes the first milestone → the customer records onboarding time against the 30-day baseline.

## 2. Personas and what they may do

| Persona (seed) | Role | Organisation access comes from | May | May not |
|---|---|---|---|---|
| Prospect (Priya, Northwind) | `prospect` | membership `admin` of their organisation | start journeys, answer, complete discovery, draft/submit/withdraw/revise proposals, accept an approved version, record outcome evidence | approve or review anything; see other organisations |
| Customer (Sam, Contoso; Mara, Fabrikam; Theo, Tailspin) | `customer` | membership of their organisation | same as prospect | same as prospect |
| Gainsight AE (Alex) | `gainsight_ae` | membership `ae_desk` of the AE desk organisation | explore services in AE language, run discovery and prepare a pathway and draft in the AE desk | reach any customer organisation; approve |
| Wigmore consultant (Cora) | `consultant` | time-limited membership `delegate` per customer (expired = nothing) | work on behalf of the delegated customer: answer, complete discovery, draft and submit, update milestones, record evidence, run the reminder sweep | approve; see non-delegated customers |
| Partner (Pat) | `partner` | `journey_grants` row per journey | read and answer within the granted journey | complete discovery, draft, approve; see the rest of the organisation |
| Commercial approver (Avery) | `approver` | membership `approver` per organisation | review an assigned organisation's submitted version: approve, return for changes, decline | approve a version they wrote; review an unassigned organisation; edit a proposal |
| Experience administrator (Ezra) | `experience_admin` | none (configuration only) | draft, simulate, publish, disable, enable and roll back personalisation rules; edit configuration in Payload | read any customer data |

Every server action runs `repo.tx(actor)`: a transaction that sets the actor's organisation and journey scope, so
PostgreSQL row-level security (FORCED, as the non-privileged role `portal_app`) returns only permitted rows. A role
alone grants nothing (prompt §8). Source: `src/portal/types.ts`, `src/db/withActor.ts`, `db/portal/001_init.sql`.

## 3. Step by step

Routes are App Router pages (`src/app/(portal)/…`) and route handlers (`/portal-api/…`). Every mutation is a JSON
POST through `src/portal/api.ts`: same Origin, `application/json`, 16 KB cap, strict schema, rate limit, signed-in
actor. Errors never echo input. "Events" are rows in `portal.journey_events`; "audit" rows are in
`portal.audit_events` (ids only, never answer values); "decisions" are rows in `portal.decision_logs` (rule id,
version, outcome, reason, correlation id).

### Step 1. Objective entry
- **Personas:** anyone; starting a journey needs a signed-in prospect, customer, AE or consultant.
- **Screen / route:** landing `/` (hero question "What would you like to achieve today?", free text, 8 starting
  points, 3 product entry points, a live preview of how the first education question routes); `/explore/[key]`
  (what we will ask and why); `/sign-in` (dev personas in development builds only).
- **Test ids:** `objective-input`, `objective-explore`, `objective-matches`, `start-<objective>`, `explore-<objective>`,
  `objective-list`, `objective-<key>`, `product-<key>`, `pathway-preview`, `preview-branch-<value>`, `sign-in-link`.
- **Entry:** none. **Exit:** journey created (`POST /portal-api/journeys`), browser goes to the discovery runner.
- **Data written:** `journeys` row (stage `discover`, pinned question-set key and version, free-text objective ≤ 500
  chars). Free text sent to `/portal-api/classify` is not stored (deterministic keyword classifier).
- **Events / audit / decisions:** event `journey_started`; audit `create journey allowed`; decision
  `objective_selected` (content slot). First visit with no journey: decision `portal_visit` → rule
  `first-visit-objective-picker`.
- **Permissions:** `canAuthorProposal` roles, and only for an organisation in the actor's memberships (else 404).
- **Error / empty:** empty text → inline toast, nothing sent; no match → "No starting point matched those words";
  anonymous → "See what we ask" then sign-in with `next=` preserved; unknown objective → uniform 404.
- **Tests:** e2e `S1 prospect: objective-first entry…`, `Landing: objective links…`, `Workflow <family>` (start from
  `/explore/<objective>`), `Design: hero preview…`.

### Step 2. Adaptive discovery
- **Personas:** journey contributors (prospect, customer, AE, consultant, partner within a grant).
- **Screen / route:** `/workspace/journeys/[id]/discover`. **Test ids:** `question-form` (`data-qid`), `question-prompt`,
  `choices`, `choice-<value>`, `answer-number|text|date`, `answer-unknown`, `answer-na`, `question-next`,
  `question-back`, `question-error`, `save-state`, `progress-label`, `question-list`, `jump-<qid>`, `rule-content`,
  `discovery-review`, `complete-discovery`.
- **Entry:** journey stage in `discover | clarify | recommend | validate` (answers lock once a proposal is in review).
  **Exit:** all required visible questions answered or marked unknown → `complete-discovery`.
- **States:** per answer `answered | unknown | not_applicable`; question visibility re-evaluated from the pinned
  question-set version after every save (branching).
- **Data written:** `answers` upsert + `answer_revisions` append (revision n+1) + `journeys.current_qid`, in one
  transaction. Validation runs in the browser and again on the server against the current branch.
- **Events / decisions:** event `answer_saved` (qid, revision, state); decision `answer_saved` (content slot, e.g. rule
  `skilljar-optimisation-guide` with fallback `which-platform`).
- **Error / empty:** inline field error (`role=alert`); server 422 for out-of-range or hidden-branch answers; unknown
  field → 422 (mass assignment); locked stage → 409; database down → error boundary "Nothing you saved has been lost".
- **Save and resume:** the next visit selects rule `resume-assessment` (priority 50) and links to the saved question.
- **Tests:** e2e S1–S5 discovery, `Runner controls…`, `Keyboard only…`, all `Workflow <family>` runs; unit branching
  and validation; DB answers and rollback.

### Step 3. Summary and corrections
- **Screen:** journey `?tab=summary` (default tab). **Test ids:** `summary`, `summary-<qid>`, `correct-<qid>`,
  `missing-info`, `readiness-gaps`, `continue-discovery`.
- **Content:** confirmed objective, requirements, existing systems, constraints, success criteria, timeline, missing
  information, assumptions (from `assumptionIfUnknown`), readiness gaps.
- **Entry:** any answer saved. **Exit:** the user corrects an answer (back to step 2) or completes discovery.
- **Data written:** none (computed by `summarize()`).
- **Tests:** e2e S1 (`readiness gap shown`), `Runner controls…` (`correct from summary`), Workflow runs.

### Step 4. Recommendation
- **Persona:** completing discovery: prospect, customer, AE, consultant (not partner).
- **Route:** `POST /portal-api/journeys/[id]/complete`; screen `?tab=recommendation`.
  **Test ids:** `recommendation` (`data-pathway`), `recommendation-title`, `evidence-confidence`, `needs-validation`,
  `create-proposal`, `no-recommendation`.
- **Entry:** `progress.complete`. **Exit:** stage `recommend`; recommendation stored; roadmap generated when a pathway
  matched.
- **Data written:** `recommendations` (body with `source: seeded-deterministic`, pathway, why, alternatives,
  prerequisites, dependencies, risks, benefits, next steps, explanation, gaps); stage → `recommend` and
  `discovery_completed_at`.
- **Events / audit / decisions:** event `discovery_completed`; audit `complete_discovery journey allowed`; decision
  `discovery_completed` → rule `discovery-complete-recommend`.
- **Evidence chip:** `Evidence complete` / `Evidence: needs validation` / `Evidence insufficient` (what the chip
  measures is the completeness of discovery evidence, not delivery progress).
- **Error / empty:** required answers missing → 422 with the list; no pathway matched → "Consultant review needed",
  no roadmap, no outcome promised (board 16).
- **Tests:** unit `recommendations…`; e2e S1, S2, S3, S5 and the four `Workflow <family>` runs (pathway asserted).

### Step 5. Roadmap
- **Screen:** `?tab=roadmap`. **Test ids:** `roadmap`, `no-roadmap`.
- **Content:** stages, workstreams, milestones, dependencies, estimated effort days, start/end dates (estimate:
  start two weeks after approval), expected outcomes, next actions. Labelled "Estimate, not a commitment".
- **Data written:** `roadmaps` (via the idempotent local workflow executor, idempotency key `roadmap:<journey>:<rec>`;
  `workflow_runs` row).
- **Tests:** unit roadmap; DB workflow idempotency; e2e S1 and Workflow runs open the tab.

### Step 6. Governed draft proposal
- **Personas:** authors: prospect, customer, AE, consultant of the journey's organisation.
- **Route:** `POST /portal-api/journeys/[id]/proposal` (create), `POST /portal-api/proposals/[id]` with
  `submit | revise | withdraw`. **Screen:** `?tab=proposal`. **Test ids:** `proposal` (`data-status`),
  `proposal-status`, `pricing`, `fictional-pricing`, `proposal-assumptions`, `assumptions-input`, `save-revision`,
  `submit-proposal`, `withdraw-proposal`, `review-outcome`, `no-proposal`.
- **Entry:** recommendation and roadmap exist; no live proposal (a declined or withdrawn proposal allows a new
  draft, which starts at version 1). **Exit:** submitted (stage `approve`) or withdrawn (stage back to `recommend`).
- **Content:** customer objective, pathway, confirmed scope, proposed activities, assumptions, exclusions, timeline,
  draft pricing labelled "FICTIONAL DEMO PRICING: not a Wigmore offer" (`priceDraft` refuses a non-fictional package).
- **Data written:** `proposals` (status `draft`, version 1); `proposal_versions` (body, sha-256 fingerprint of the
  canonical body, author). A revision inserts version n+1; earlier versions are immutable (trigger
  `proposal_versions_immutable`).
- **Events / audit:** `proposal_drafted` (stage `validate`), `proposal_revised`, `proposal_submitted` (stage
  `approve`), `proposal_withdrawn` (stage `recommend`); audit `create proposal`, `submit`, `revise`, `withdraw`
  allowed/denied.
- **Notifications:** on submit, rule `proposal-review-notify` sends an internal message to each assigned approver,
  once per submission round (dedupe `proposal-review-notify:<proposal>:<version>:r<round>:<approver>`).
- **Error:** second live proposal → 409; revise outside `draft | changes_requested` → 409; submit outside `draft` → 409
  (a returned version is revised into a new version before it goes back); withdraw outside
  `draft | in_review | changes_requested` → 409.
- **Tests:** unit transition matrix; e2e S1, `Proposal lifecycle…`, `Workflow migration` (revise → v2, v1 unchanged and
  immutable), `Workflow general` (withdraw → new draft), `Workflow retention` (withdraw while in review).

### Step 7. Commercial review and approval
- **Persona:** commercial approver with an active `approver` membership for the proposal's organisation.
- **Route:** queue `/internal/approvals` → `/internal/proposals/[id]` (authorises, then opens the journey's proposal
  tab, the single rendering of a proposal). Action `POST /portal-api/proposals/[id]` with
  `approve | request_changes | reject`, the reviewed version's fingerprint and a comment (required to return or
  decline). **Test ids:** `approval-queue`, `review-<proposal>`, `empty-queue`, `open-review`, `review-form`,
  `review-comment`, `approve-proposal`, `request-changes`, `reject-proposal`, `approved-version`.
- **Entry:** proposal `in_review`. **Exit:** `approved` (version flagged approved, `approved_version` set),
  `changes_requested` (stage back to `validate`) or `rejected` (stage back to `recommend`).
- **Data written:** `approvals` (append-only: version, decision `approved | changes_requested | rejected`, approver,
  fingerprint, comment).
- **Database guarantees:** `check_approval` refuses an approver who wrote the version, a fingerprint that changed, an
  unassigned approver, or an approver who is not the acting principal. `check_proposal_status` (migration 004)
  refuses `approved`, `changes_requested` or `rejected` without a matching review row, any change to a terminal
  proposal (`accepted`, `rejected`, `withdrawn`) and any change of the approved version.
- **Events / audit / messages:** `proposal_approved` (author gets portal message `proposal-approved`),
  `proposal_changes_requested` (message `proposal-changes-requested` with the comment), `proposal_rejected` (message
  `proposal-declined` with the comment); audit allowed/denied for every attempt.
- **Error:** not assigned → 403 (unassigned organisation's proposal is not even visible: 404); own version → 403;
  stale fingerprint → 409; comment missing → 422; not in review → 409.
- **Tests:** unit transitions; DB approval suite and `review outcomes…`; e2e S1, S7, `Proposal lifecycle…`, all four
  `Workflow <family>` runs.

### Step 8. Customer acceptance
- **Persona:** prospect or customer of the organisation.
- **Next action:** rule `proposal-approved-accept` (priority 55, `portal_visit`, condition
  `approvedAwaitingAcceptance > 0`) links to the approved proposal (`{{approvedHref}}`).
- **Route:** `POST /portal-api/proposals/[id]` `accept`. **Test ids:** `next-action` (`data-rule`), `next-action-link`,
  `accept-proposal`.
- **Entry:** `approved`. **Exit:** `accepted` (terminal), stage `deliver`.
- **Data written:** milestones from the roadmap (owner `joint`, due at stage end); one outcome from the discovery
  answers (metric, unit, direction, baseline, target, measurement period from acceptance to the customer's
  first-results date). Event `proposal_accepted`; audit `accept allowed`.
- **Error:** accepting anything but an approved proposal → 409; an approved quote cannot be revised (409) or
  re-approved (409).
- **Tests:** e2e S1, Workflow runs (`acceptance next action for the customer`).

### Step 9. Workspace delivery
- **Personas:** consultant (updates), customer and partner (read).
- **Screens:** `/workspace` overview (next action, content card, active objectives, proposals, upcoming milestones,
  outcomes, recent activity, pilot metrics for internal roles); journey `?tab=delivery`; `/workspace/messages`.
  **Test ids:** `journey-list`, `journey-<objective>`, `delivery`, `milestone-<id>`, `ms-done-<id>`, `ms-delay-<id>`,
  `no-delivery`, `message-list`, `message-<template>`, `content-card`, `pilot-metrics`.
- **Route:** `POST /portal-api/milestones/[id]` `{ status }` (consultant only).
- **Data written:** milestone status; event `milestone_<status>`; audit `update milestone`.
- **Delay:** marking `delayed` (or a due date passing) → rule `milestone-delayed-notify` notifies delegated consultants
  (cap 1 per 24 h, dedupe per milestone per day) and rule `milestone-delayed-corrective` shows the customer
  "A milestone is behind plan" linking to that journey (`{{delayedHref}}`).
- **Error:** non-consultant → 403; other organisation or unknown id → identical 404.
- **Tests:** e2e S4, Workflow runs (`milestone done`), IDOR check; DB dedupe.

### Step 10. Outcome measurement
- **Personas:** customer of the organisation, consultant.
- **Route:** `POST /portal-api/outcomes/[id]` `{ actual, evidence }`. **Test ids:** `outcome-<id>`, `outcome-meter-<id>`
  (`data-exceeded`, `data-below`), `outcome-meter-<id>-target`, `outcome-status-<id>`, `outcome-actual-<id>`,
  `outcome-evidence-<id>`, `record-outcome-<id>`.
- **Entry:** an outcome exists (journey accepted). **Exit:** first measured actual moves stage `deliver → measure`
  (event `measurement_started`).
- **Data written:** `outcomes.actual`, evidence item (label, date, source, recorded by); event `outcome_recorded`;
  audit `update outcome`; decision `outcome_recorded` → rule `outcome-evidence`.
- **Display:** status `Not measured | On track | Off track | Met | Target exceeded | Regressed`; the meter's scale spans
  baseline → target and stretches to include the actual, with a target mark, so a result beyond target or below
  baseline is visibly different from "exactly met". Seeded demo outcomes are labelled "Demo data · not a customer
  result".
- **Tests:** unit outcome maths and meter scale; e2e S4, Workflow runs (`journey reaches measure`), `Design…`.

## 4. State machines

### Journey stage (`portal.journeys.stage`)

```mermaid
stateDiagram-v2
  [*] --> discover: journey_started
  discover --> recommend: discovery_completed
  recommend --> validate: proposal_drafted
  validate --> validate: proposal_revised
  validate --> approve: proposal_submitted
  approve --> validate: proposal_changes_requested
  approve --> recommend: proposal_rejected
  validate --> recommend: proposal_withdrawn
  approve --> recommend: proposal_withdrawn
  approve --> deliver: proposal_accepted (after approval)
  deliver --> measure: measurement_started (first actual recorded)
  measure --> [*]
```

`clarify` and `closed` exist in the schema but nothing moves a journey there yet (gap G11, G12). The journey header
shows the stage once, as the stepper (`journey-stage` is the current item).

### Proposal (`portal.proposals.status`, `src/engine/commercial.ts`)

| From \ action | submit (author) | approve (approver) | request_changes (approver) | reject (approver) | revise (author) | accept (customer) | withdraw (author) |
|---|---|---|---|---|---|---|---|
| draft | in_review | — | — | — | draft (v n+1) | — | withdrawn |
| in_review | — | approved | changes_requested | rejected | — | — | withdrawn |
| changes_requested | — (revise first) | — | — | — | draft (v n+1) | — | withdrawn |
| approved | — | — | — | — | — | accepted | — |
| accepted, rejected, withdrawn | terminal | terminal | terminal | terminal | terminal | terminal | terminal |

"—" is refused with 409; a missing capability with 403. Reviewers may not review a version they wrote (app 403 and
database trigger). Unit test `commercial: every state × action pair matches the documented state machine` checks all
49 pairs.

```mermaid
stateDiagram-v2
  [*] --> draft: create (v1)
  draft --> draft: revise (v n+1)
  draft --> in_review: submit
  changes_requested --> draft: revise (v n+1)
  in_review --> approved: approve (fingerprint)
  in_review --> changes_requested: request_changes (comment)
  in_review --> rejected: reject (comment)
  draft --> withdrawn: withdraw
  in_review --> withdrawn: withdraw
  changes_requested --> withdrawn: withdraw
  approved --> accepted: accept
  accepted --> [*]
  rejected --> [*]
  withdrawn --> [*]
```

### Approval record (`portal.approvals`, append-only)
One row per review decision per version per approver (`UNIQUE (proposal_id, version, approver)`): `approved`,
`changes_requested` or `rejected`, with the fingerprint of the exact content reviewed. Because each approver reviews a
version once, a returned version must be revised (new version) before it is submitted again; the engine refuses a
resubmission of unchanged content (409). Approval rows are never updated or deleted by the application role.

### Rule lifecycle (board 17)
Draft → simulate (synthetic context, logged as `simulated`) → publish (new immutable `ruleVersion`) → monitor
(decision log) → disable / enable / roll back (restores the previous version as a new version). `src/portal/rulesAdmin.ts`,
e2e S8 and `Rule console…`.

## 5. Hand-offs between personas

| # | From → to | Trigger | What is handed over | Channel | Guard |
|---|---|---|---|---|---|
| H1 | Prospect/customer → (self, later) | leaves an assessment unfinished | resume link to the saved question | portal next action `resume-assessment`; service email preview only if opted in (`resume-reminder-email`, ≥ 3 days, cap 1/week) | consent preference; email adapter previews only |
| H2 | Customer → consultant | delegation exists | the customer's journeys, answers and proposals | `/internal` list | delegation membership with expiry; expired = nothing |
| H3 | Gainsight AE → pathway | AE desk discovery | AE-language catalogue and a prepared pathway in the AE desk | portal content `ae-service-catalogue` | AE desk organisation only (transfer to a customer tenant: G15) |
| H4 | Customer → partner | journey grant | one journey, readable and answerable | journey page | `journey_grants`; rest of the organisation invisible |
| H5 | Author → approver | submit | the exact version (fingerprint) | internal message `approver-review` (rule `proposal-review-notify`), approval queue, approver next action `proposal-awaiting-review` | approver membership for that organisation |
| H6 | Approver → author | return for changes / decline | decision and comment | portal message `proposal-changes-requested` / `proposal-declined`; callout `review-outcome` on the proposal | comment required (app and API) |
| H7 | Approver → customer | approve | the approved version | portal message `proposal-approved`; next action `proposal-approved-accept` | only prospects/customers of that organisation can accept |
| H8 | Customer → consultant (delivery) | acceptance | milestones and the outcome definition | delivery tab | consultant delegation |
| H9 | Delivery → consultant | milestone delayed | the late milestone | internal message `consultant-assist` (rule `milestone-delayed-notify`); customer sees `milestone-delayed-corrective` | dedupe per milestone per day |
| H10 | Customer/consultant → leadership | outcome recorded | measured actual and evidence, pilot metrics | delivery tab, overview pilot metrics | demo data labelled; no improvement claimed without a baseline |
| H11 | Administrator → everyone | rule published | new rule version | decision engine | rules never override authorisation or approvals (`ALLOWED_ACTIONS`, `decide(authorized:false)`) |

## 6. Gap table

Source codes: **P§n** master build prompt section; **SN** source notes (workshop, Dec 14 brainstorm, reference doc);
**B nn** V3 board tab. "Implemented" is Yes / Partial / No. Evidence names the CI test (run ids in
`docs/MILESTONES.md`). Items marked *fixed now* were closed in this change.

| ID | Source requirement | Source | Implemented? | Evidence / test | Gap | Label |
|---|---|---|---|---|---|---|
| G1 | Start from "What would you like to achieve today?", own words, starting points, product entries | P§10, SN, B10 | Yes | e2e S1, `Landing…` | — | Confirmed |
| G2 | No contact or commercial data at the start of discovery | P§11, SN workshop | Yes | seed has no contact questions; e2e S1 | — | Confirmed |
| G3 | Adaptive branching (no LMS / Skilljar / other), migration, retention on one engine | P§11, B05, B16 | Yes | unit branching; e2e S1–S5; `Workflow <family>` ×4 | — | Confirmed |
| G4 | Save, resume, revise; unknown stays unknown | P§11, B05, B15 | Yes | e2e S2, `Runner controls…`; DB revisions | — | Confirmed |
| G5 | Summary with missing info, assumptions, readiness gaps; user can correct | P§12 | Yes | e2e S1, `Runner controls…` | — | Confirmed |
| G6 | Recommendation with why, alternatives, prerequisites, dependencies, risks, benefits, next steps; seeded, never shown as ontology-backed | P§12, B04 | Yes | unit; e2e Workflow (pathway), label | — | Confirmed |
| G7 | Recommendation chip must not read as delivery status | DESIGN-REVIEW pass 4 | Yes (*fixed now*) | e2e Workflow (`recommendation chip says what it measures`) | — | Proposal |
| G8 | Roadmap: stages, workstreams, milestones, dependencies, effort, outcomes, next actions | P§16, B10 | Yes | unit roadmap; e2e | — | Confirmed |
| G9 | Draft → Review → Authorised approval → Approved version; unauthorised users cannot approve or alter an approved quote | P§16, B07, B18 | Yes | unit matrix; DB approval suite; e2e S1, S7, Workflow | — | Confirmed |
| G10 | Review can **decline** a version (not only approve or return); declined and withdrawn proposals are terminal; a new draft can follow | P§16 (governed approval), B17 (recoverable) | Yes (*fixed now*: `reject`, migration 004, UI "Decline", "Prepare a new draft") | unit matrix; DB `review outcomes…`; e2e `Workflow retention` | Whether a decline should close the whole journey or only the proposal | Proposal; closure rule Requires Mark |
| G11 | Board 04 step 5 "Validate: consultant checks unknowns" as an explicit step | B04, B05 | Partial | consultant can answer and correct on behalf (e2e S6); `needs-validation` callout | No explicit consultant sign-off before submission; stage `clarify` unused | Requires Mark (is sign-off mandatory?) |
| G12 | Journey closure after measurement | P§17, B04 step 8 | No | — | No rule for when a journey is `closed` (all milestones done? measurement period ended?) | Requires Mark |
| G13 | Approved quote surfaced to the customer for acceptance | B07 "Proposal approved → recipient authorised → show review / acceptance" | Yes (*fixed now*: rule `proposal-approved-accept`) | e2e Workflow (`acceptance next action`) | — | Confirmed (board) |
| G14 | Author learns why a version was returned or declined | P§15 (notifications), B15 | Yes (*fixed now*: portal messages + callout) | e2e Workflow (`author told why`) | — | Proposal |
| G15 | AE-prepared pathway handed to the customer's own workspace | P§8, SN brainstorm | No | AE works in the AE desk (e2e S5) | Transfer of a journey from the AE desk to a customer tenant needs consent and ownership rules | Requires Mark |
| G16 | Prospect can "save or request help" | B03 | Partial | save is automatic; consultants notified on delay | No customer-initiated "ask a consultant" (prospects have no delegated consultant to route to) | Requires Mark (routing queue) |
| G17 | Withdraw a proposal from the UI | P§16 lifecycle | Yes (*fixed now*: `withdraw-proposal`) | e2e `Workflow general`, `Workflow retention` | — | Proposal |
| G18 | Resubmission notifies the approver again | P§13 "Proposal generated → notify reviewer" | Yes (*fixed now*: dedupe per review round) | e2e Workflow (`notified once per submission`) | — | Proposal |
| G19 | Corrective and acceptance actions link to the right journey | P§13 rules | Yes (*fixed now*: `{{delayedHref}}`, `{{approvedHref}}`) | e2e Workflow (`next action links to this journey`) | — | Proposal |
| G20 | Delivery: milestones, delay → corrective action and consultant notice | P§17, B07, B15 | Yes | e2e S4, Workflow | — | Confirmed |
| G21 | Outcome: metric, baseline, target, actual, **measurement period**, evidence, status | P§17, B08 | Yes (*fixed now*: period set at acceptance) | e2e Workflow (`outcome has a measurement period`) | — | Proposal (period rule) |
| G22 | Outcome beyond target must not look identical to "met" | DESIGN-REVIEW pass 4 | Yes (*fixed now*) | unit `meter scale`; e2e Workflow retention, `Design…` | — | Proposal |
| G23 | Journey reaches a measurement stage | B04 step 8, P§17 | Yes (*fixed now*: `deliver → measure`) | e2e Workflow (`journey reaches measure`) | — | Proposal |
| G24 | Decisions recorded and traceable (rule id, version, correlation) | P§13, B06 | Yes | DB rule log; e2e Workflow (`decisions logged`) | — | Confirmed |
| G25 | Relevant audit trail for writes, not only denials | P§19 | Yes (*fixed now*: allowed rows for journey create/complete, proposal create, milestone and outcome updates) | e2e Workflow (`proposal actions audited`) | Retention period for audit rows | Requires Mark (DPO) |
| G26 | Organisation isolation, IDOR, CSRF, mass assignment, rate limits | P§19, B18 | Yes | DB as `portal_app`; e2e S2 negative, IDOR, rate limits | — | Confirmed |
| G27 | Secure headers and a suitable CSP | P§19 | Yes (*fixed now*: per-request nonce CSP without script `unsafe-inline`; COOP; CI headers check) | CI step `Production build … headers-check`; e2e `Console…` (no CSP violation in Chromium) | Payload admin keeps a static policy with `unsafe-inline` (G-CSP-ADMIN) | Proposal |
| G-CSP-ADMIN | CSP for Payload's admin UI | P§19 | Partial (*M11*: Payload's JSON editor no longer needs a CDN; Monaco is self-hosted, the static admin policy keeps `script-src 'self' 'unsafe-inline'` and adds only `worker-src 'self' blob:`) | headers-check covers `/admin`, `/api` baseline; CI job `e2e-admin` drives the admin in Chromium with a console check | Third-party admin code; nonce support not verified, so `'unsafe-inline'` stays for /admin only | Proposal (revisit with Payload upgrade); DR-M11-5 |
| G28 | Real Keycloak authentication | P§7, P§19, SN workshop | Partial | adapter + unit; production build has no persona sign-in (CI) | No realm or client exists | Requires Mark |
| G29 | Email channel | P§15 | Partial | preview adapter only; Payload email adapter sends nothing | Real adapter, consent wording, retention | Requires Mark |
| G30 | Multi-level approval authority (amount thresholds) | P§16 | No | one approval level | Authority matrix | Requires Mark |
| G31 | Customer declines an approved version | P§16 | No | accept only | Whether customers can decline and what follows | Requires Mark |
| G32 | Pilot measures: discovery time, completion, time to proposal, revisions, consultant effort | P§24, B12 | Partial | `pilotMetrics()` (DB test) | Consultant effort and cost per workflow need a time-capture policy | Requires Mark |
| G33 | Workflow failure shows a recoverable status and retries idempotently | B17, B18 | Partial | idempotent executor (DB test) | No UI state for a failed roadmap run; real runtime not chosen | Requires Mark (runtime) |
| G34 | Real ontology-backed recommendations | P§12, P§18, B09 | No (by design) | ports + local adapter | Ontology contract | Requires Mark |
| G35 | Real packages and pricing | P§16, P§25 | No (by design) | fictional packages enforced | Real offer catalogue | Requires Mark |

## 7. How the workflow is tested end to end

`scripts/e2e.mjs` → `Workflow <family>` runs one continuous journey per objective family on the same engine, as
customer Sam (Contoso), approver Avery and consultant Cora, with no seeded shortcuts after the objective:

| Family (objective) | Pathway asserted | Review path | Ends |
|---|---|---|---|
| Education (`improve-onboarding`) | `edu-new-academy` | submit → approve | accepted → milestone done → measured (on track) |
| Migration (`migrate-platform`) | `cs-migration-gainsight` | submit → return for changes → revise (v2; v1 byte-identical and immutable even to the DB owner) → resubmit → approve | accepted → measured (met) |
| Retention (`reduce-churn`) | `retention-health` | submit → decline (terminal, 409 on submit/accept/revise, trigger refuses the DB owner) → new draft → submit → withdraw while in review → new draft → submit → approve | accepted → measured (beyond target) |
| General (`reduce-cost`) | `general-consultant` | withdraw draft → new draft → submit → return for changes (unchanged resubmission refused, 409) → revise (v2) → submit → approve | accepted → measured |

Each run also asserts: one status chip per object; the approver notified once per submission; the author's
portal message; the customer's acceptance next action and its link; milestones and an outcome with a measurement
period after acceptance; journey events in order; decision-log rule ids; audit rows for proposal actions; the
overview showing the journey in Measure. Every page in the whole e2e run is watched for console errors and uncaught
exceptions (final `Console` check). The full 7 × 7 proposal transition matrix is a unit test; database-level
guarantees are DB tests as `portal_app`.

## 8. M11 additions and the human-workflow audit

**Outcome verification** (`db/portal/006_outcome_verification.sql`): `target_set → result_recorded → evidence_submitted →
verification_pending → verified | returned` (a return needs a reason). Any new result is a new append-only version and
starts again at `result_recorded`; earlier versions, evidence and reviews stay. The page shows the self-reported value
(latest version) next to the verified value (the version a reviewer verified), each as achieved / exceeded / not at
target, following the metric's direction (lower or higher is better). Verification writes `outcome.verified` to
`journey_events` (not a rule trigger).

**Conversation mode**: `?mode=chat` on the discovery page is the same journey, question set, branching, validation and
answer endpoint as the form; switching keeps every answer and creates nothing.

**Audit of the human flows** (who does what, where it is now visible):

| Persona | Human work | Where | Status in M11 |
|---|---|---|---|
| Customer | answers discovery (form or conversation), drafts and submits proposals, records results and evidence, requests verification, asks for help | journey page, `/workspace/chat`, delivery tab | sees the actions on their journeys read-only on `/workspace/actions`; receives responses and correction requests as portal messages |
| Consultant (delegated) | discovery review, help requests (respond / request correction / complete), result recording, outcome verification of results they did not record | `/workspace/actions`, delivery tab | routed automatically (demonstration routing, DR-M11-4) |
| Approver (assigned) | commercial review, outcome verification | `/workspace/actions` → proposal tab / delivery tab | completes with the review record; never routed their own version |
| Gainsight AE | prepares pathways in the AE desk | workspace | no routed actions yet (AE assignment is DR-C4) |
| Partner | answers a granted journey | journey page | no organisation scope, so no actions (tested) |

Negative permissions are tested in `scripts/db-m11-test.ts` (services and direct SQL as `portal_app`) and
`scripts/e2e-m11.mjs` (HTTP): only the assignee moves a manual action, derived actions follow their subject, history is
insert-only.
