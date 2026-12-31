# Website personalisation: the existing event architecture and how the portal reuses it (M10)

Scope: requirement 3 of M10. File references marked **site:** are to the existing Wigmore website (private repository),
read from a read-only clone and never modified. References marked **portal:** are to this repository. Statements are
labelled **Confirmed** (read in the code), **Proposal** (this build's choice) or **Requires Mark** (needs the DPO's or
product owner's decision). All data in examples is fictional.

## 1. What the website does today (Confirmed, read in the code)

### 1.1 The `/track` endpoint
- **site:** `src/app/(frontend)/track/route.ts:34` `POST /track`: first-party, server-side collection, no third-party script.
- Body schema: `{ event, assetKey, path }` only. `event` and `assetKey` must match `TOKEN = /^[a-z0-9][a-z0-9:_./-]{0,79}$/i`
  (`route.ts:12`); body at most 2,048 bytes (`route.ts:13`); `path` keeps the path only, never the query string or fragment
  (`route.ts`, "path only" comment). Rate limit 120 per 10 minutes per client (`route.ts:14`, `route.ts:46`).
- Gate: `settings.collect && performanceGranted(wig_consent, currentCookiePolicy)` (`route.ts:36`). Without it the answer
  is `204`, nothing is collected, an old `wig_aid` cookie is deleted and, when storage is on, unlinked from stored rows
  (`unlinkBrowser`, `route.ts:42`).
- With consent: an anonymous first-party id `wig_aid` (httpOnly, `route.ts:75`) whose lifetime never outlives the consent
  (`wigAidMaxAge`). Storage: `analytics-events` table when Site settings › Analytics › store + retention are on
  (**site:** `src/analytics/store.ts` `recordEvent`, `purgeOldEvents`, `maybePurge`), else `EVENTS_SINK_URL`, else the server log.
- Settings: **site:** `src/analytics/settings.ts` (`collect` = serverSideEvents; `store` = storeEvents + retention days).

### 1.2 Event names in use
| Event | Sent by | Asset key |
|---|---|---|
| `page_view` | consent banner script on each full page load when page views are on (**site:** `src/lib/consentScript.ts:65`) | `page` |
| `consent_changed` | banner script `sync()` after a choice that grants performance (**site:** `src/lib/consentScript.ts:37`) | `consent-banner` |
| `cta_clicked` (or the CTA's own `analyticsEvent`) | click beacon in **site:** `src/app/(frontend)/layout.tsx:103` on any `[data-track-key]` element; CTAs set it in **site:** `src/components/Cta.tsx:8` | the CTA's `trackingKey` |
| `document_card_clicked` | **site:** `src/web-blocks/proof.tsx:106` | the document's `trackingKey` |
| `click` | default for any other `[data-track-key]` element (pages, services, documents, forms) | `trackingKey` |

Tracking keys are system-owned and never change after creation: `<prefix>_<slug>` with prefixes `page`, `doc`, `svc`,
`form`, `cta` (**site:** `src/fields/tracking.ts:31`).

### 1.3 Cookie-consent categories and how consent gates events
- Cookie `wig_consent` (strictly necessary; remembers the answer): `v=1&pol=<policy ref>&ver=<version>&at=<ISO time>&<category>=1|0`
  (**site:** `src/lib/consentCookie.ts:17`). Categories: `strictly-necessary` (never stored, always on), `functional`,
  `performance`, `targeting` (**site:** `src/collections/content/policy.ts:34`).
- Validity: at most 6 months (`CONSENT_MAX_AGE_S`, `consentCookie.ts:19`) and only for the CURRENT published cookie policy
  reference and version (`consentIsCurrent`, `consentCookie.ts:55`; `performanceGranted`, `consentCookie.ts:73`).
- Behavioural events need `performance`. The banner script sends nothing before consent and only `clear()` (a POST with
  no body, to delete `wig_aid`) after a refusal or withdrawal (**site:** `src/lib/consentScript.ts:38`). The server re-checks.
- Consent records: optional normalised consent events (ISO/IEC TS 27560 shape) in **site:** `src/governance/consent.ts` and
  collection `src/collections/trust/ConsentEvents.ts`, stored only when Site settings › Privacy › "Record cookie choices" is on.

## 2. What the portal reuses (portal code)

| Website piece | Portal equivalent | Notes |
|---|---|---|
| `wig_consent` format and `performanceGranted()` | **portal:** `src/lib/consent.ts` (`decodeConsent`, `encodeConsent`, `consentIsCurrent`, `performanceGranted`) | Same cookie name, format, categories, 6-month rule and policy match. Unit tests `consent mirror …` (`scripts/unit-m10-test.ts`). |
| Current published cookie policy (`currentCookiePolicy`) | `PORTAL_COOKIE_POLICY` (`pol` `POL-COOKIE`, `ver` `0.2`, overridable by env) | **Proposal**: the portal has no policy of its own; one shared policy is **Requires Mark** (DR-P1). |
| `POST /track` `{event, assetKey, path}` | **portal:** `POST /portal-api/track` (`src/app/(portal)/portal-api/track/route.ts`, `trackEvent` in `src/portal/engagement.ts`) | Same token rule, same bounds, query string dropped. Allowed events: `page_view`, `cta_clicked`, `document_card_clicked`, `click`. |
| Banner/beacon only sends after consent | `Track` component (**portal:** `src/components/Engagement.tsx`) checks the cookie in the browser before sending; the server re-checks | Explore pages send `page_view` with asset key `objective_<key>`; the overview sends `portal_overview`. |
| Banner choice | Account › "Personalise with my activity (performance cookies)" writes `wig_consent` in the site's format (**portal:** `src/components/Prefs.tsx` `ConsentPrefs`) | Off = `performance=0`, a withdrawal. |
| `analytics-events` table, `wig_aid` | **Not copied.** Events are stored as `portal.journey_events` rows `web:<event>` of the signed-in person (`data: {assetKey, path, source: 'track'}`) | No new table, no browser identifier, RLS by organisation. No CDP. |

Differences, on purpose:
- The portal only collects for signed-in people (every portal-api route needs a session); anonymous website traffic stays
  with the website's own `/track`.
- The answer without consent is `200 {collected:false}` rather than `204` (the portal's route wrapper always answers JSON).
- Journey event names cannot be injected: only the four website event names are accepted and they are stored under the
  `web:` prefix, which the activity feed never shows (`repo.recentEvents`).

## 3. How permitted behaviour changes the experience

Inputs to the decision context (portal_visit on the overview), built in `overview()` (**portal:** `src/portal/services.ts`):

| Context key | Source | Used only with consent |
|---|---|---|
| `consentPerformance` | `performanceGranted(wig_consent)` read on the server for this request | — (it is the gate) |
| `recentAssets` | asset keys of this person's `web:*` events in the last 30 days | yes |
| `returningVisit` | two or more consented `page_view` events (or page views on two days) | yes |
| `objectiveKeys`, `existingCustomer`, `orgKind`, `stage` | the person's authorised journeys and role (RLS) | no (not behavioural) |

Without consent the behavioural keys are empty and the events are not even read (`repo.behaviour` is not called).

Rules that use behaviour declare it: `eligibility.consent = "performance"` (validated in Payload). Such a rule is
ineligible without consent, with the reason `consent: behavioural data not permitted`, visible in the rule preview and in
the decision log. Seeded examples (fictional, editable in Payload):
- `web-migration-interest` (card): a consented view of the migration objective shows "Moving CS platforms: what to check first".
- `banner-returning-customer` (banner): a consented returning visit by an existing customer shows "Welcome back".

The objective selected, returning visits and existing-customer context therefore change what the overview recommends,
while authorisation, organisation isolation and approvals are untouched (a rule only chooses among allowed actions).

## 4. Evidence (CI)
- Unit: `consent mirror: same cookie format and rules as the website`, `consent gate: a behavioural rule is ineligible
  without performance consent, eligible with it` (`scripts/unit-m10-test.ts`).
- DB: `website events: without performance consent nothing is stored or used; with it the event is stored and drives the
  consented rule` (`scripts/db-m10-test.ts`, as `portal_app`).
- E2E (Chromium, Firefox, WebKit core suite): `Website personalisation: with no consent nothing behavioural is collected or
  used …; withdrawing stops it` and `… returning visit + existing customer + consent shows the welcome-back banner`
  (`scripts/e2e-m10.mjs`). Run ids are in `docs/MILESTONES.md` (M10).

## 5. Open decisions
- **Requires Mark (DR-P1):** one cookie policy and consent cookie shared by website and portal (same registrable domain,
  e.g. a `portal.` subdomain with `Domain=` on `wig_consent`), or a separate portal policy. Today the portal mirrors the
  website's reference and version.
- **Requires Mark (DR-P2):** retention of `web:*` portal events (the website purges by Site settings; the portal's
  append-only events have no purge yet) and whether to unlink or delete them on withdrawal. Today withdrawal stops
  collection and stops use at decision time.
- **Requires Mark (DR-P3):** whether website events of a person who later signs in may be joined to their portal context
  (identity stitching). Not built: the website id `wig_aid` is anonymous by design and the portal never reads it.

## 6. Local integration demo (M11 item 6)

`/demo/website` in the portal is a **local integration demo, not the public website** (labelled so on the page, and
not served when `PORTAL_ENV=production`). It shows the website contract above driving content:

- **Consent**: the same `wig_consent` cookie, format and rules (`src/lib/consent.ts`); the page's own buttons write it.
- **Events**: `POST /demo/website/track` takes the site's body `{event, assetKey, path}` with the same token rule,
  size limit, path-only rule and rate limit. Without current performance consent it answers `204`, collects nothing,
  and deletes the anonymous `wig_aid` cookie and what it held; the page also sends nothing before consent.
- **Anonymous only**: the demo never reads the portal session and never writes to the portal database. What it
  remembers is keyed by the random `wig_aid`, kept in process memory for 30 minutes, at most 1,000 ids (gone on
  restart). A signed-in person who uses it gets no `web:*` event and no name on the page (e2e checks both).
- **Content**: with consent and a known topic, the approved (published) Payload content variant for that topic;
  otherwise the generic fallback `default-catalogue`. Mapping: `objective_migrate-platform` → `case-migration`,
  `objective_improve-onboarding` → `case-onboarding`, `objective_improve-education` → `new-academy-guide`.
- Evidence: e2e-m11 tests for consent absent, granted (then withdrawn) and denied, plus the no-linking test;
  unit test for variant choice and the anonymous memory. A shared cookie or event store across domains is DR-M11-6.

