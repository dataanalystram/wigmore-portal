# Design self-review

The product owner's design checklist, applied: once before closing M1 and once before M8.

**Status:** passes 1–2 were code and markup reviews. Passes 3–5 were done on real Chromium screenshots from CI (evidence artifact), reviewed one by one; current screenshots are from run 52832235165 and live in `docs/screenshots/` (resized to 1200 px, 8-bit).

References chosen for comparison:
1. **Linear-style restraint as curated on recent.design and inspora.design.** Comparison points: dense lists, mono meta, one accent.
2. **BoardUI dashboard cards and data table** (boardui.com). Comparison points: two-line status cards, table rhythm.
3. **transitions.dev** (stepper progress, tabs sliding, toast, button loading). Comparison point: motion timing.

## Pass 1 (before closing M1, 30 Dec ~14:30 GMT)

| Check | Finding | Action |
|---|---|---|
| Copy: no "unlock / seamless / empower / revolutionize / leverage AI" | `grep -riE "unlock\|seamless\|empower\|revolutioni[sz]e\|leverage ai\|supercharge\|effortless"` over `src/` returned nothing | None needed |
| Copy uses AE/CS vocabulary | Headings use the CS and AE vocabulary: "Starting points", "Commercial approval queue", "Services by deal situation", "Health scoring and early-warning plays", "CSM admin hours per week", "Gross revenue retention". Questions name concrete systems (Totango, ChurnZero, Gainsight CS, Salesforce) | Renamed "Journeys" to "Active objectives" in the overview (customers think in objectives) |
| No gradient blobs, emoji, stock art or bento | The only gradient is the site's existing hero grid mask, inherited. No emoji or icons; arrows are text glyphs (→). Lists are line-grid rows, not repeated cards | Dropped the radial accent glow the site uses on its hero (keeps the portal quieter) |
| Not centred-everything | All pages are left-aligned on a 1200px container with a main + 320px rail split | — |
| Type scale and hierarchy | Defined in `--t-xs … --t-2xl` (minor-third steps): headings at -0.03em, mono uppercase eyebrows from the site, `tabular-nums` for figures | — |
| Spacing rhythm | `--s-1 … --s-8` on a 4px base, used for every margin and padding in portal.css. A few inline `style` margins remain on the landing page | Replace the inline margins with classes (open) |
| Empty states | Every list has a purposeful empty state with a next action: no objectives, no recommendation, no roadmap, no proposal, delivery not started, queue clear, no messages | — |
| Loading states | `workspace/loading.tsx` skeleton mirrors the header, row list and rail card geometry | The journey page skeleton is not yet written (open) |
| Error states | Uniform 404 "not available" (no existence leak). `error.tsx` reassures that saved answers are safe. Inline field errors use `role=alert` and `aria-describedby` | — |
| Motion | Tokens: 150, 220 and 300 ms, one easing `cubic-bezier(.2,.8,.2,1)`. Used only for: stepper fill (300), step-in (220), tab indicator (220), toast (220), button press and hover (150), error shake (280), skeleton pulse. `prefers-reduced-motion` zeroes the tokens and every animation | — |
| Forms | One question per step with its reason; inline validation before the request; server re-validation; autosave status line; Enter submits; Back; jump-to-revise list; unknown/NA chips | Add an explicit keyboard hint on the runner (open) |
| Dense workspace screens | The journey page shows summary, missing info, assumptions and readiness gaps side by side. Proposal tab: definition list, pricing table, history rail | — |

## Pass 2 (before M8, 30 Dec ~15:50 GMT)

| Check | Finding | Action |
|---|---|---|
| Copy re-scan | Same grep: clean. Fictional labels present on pricing, demo outcomes, illustrative examples and demonstration pathways | — |
| Contrast | Tokens are the site's AA-fixed values (`--dim` #858585 on #0a0a0a ≈ 5.0:1; `--muted` ≈ 6.9:1). Status chip text uses full-strength colours on 10 % tints | axe verification **not run** |
| Focus | `:focus-visible` accent ring on every interactive element. Custom radios and checkboxes show the ring through `:has(input:focus-visible)` | Keyboard e2e check written, not run |
| Responsive | Breakpoints at 1024 (rail drops under main) and 720 (single column, nav wraps, tables scroll in `.table-wrap`) | Overflow check written, not run |
| Screenshot comparison against references 1–3 | **Not possible yet** (see top) | Blocked |

## Pass 3 (screenshots from CI runs 52799571288 and 52800889359)

| Screen | Finding (seen in the PNG) | Fix (commit bd8ec39), verified in run 52803874290 |
|---|---|---|
| Every page at tablet and mobile | Content touched the screen edges: `.page { padding: X 0 }` zeroed the `.container` gutters | `.page` sets only top and bottom padding |
| Every page | Typography fell back to DejaVu Sans on the CI machine: heavy, generic headlines | Inter and JetBrains Mono self-hosted at build time with `next/font` (no browser request to Google) |
| Landing, product entry points | Each objective link carried the card padding (descendant selector), so the three columns looked empty and uneven | `.product-list > li` only |
| Journey header | A long free-text objective became a three-line 44 px H1 that dominated the page | Long objectives (> 60 chars) use a smaller title capped at 34ch |
| Discovery runner | Focus moved to the next question and scrolled the progress bar under the sticky header; screenshot caught the step-in animation half faded | `scroll-margin-top` on the question legend; screenshots taken with animations disabled |
| Delivery, workspace outcomes | "Baseline 7days", raw owner values "wigmore / joint" | `withUnit()` (7 days, 38%), owner labels |
| Rule console | Rule names wrapped to five lines in a narrow column | Narrow columns hug their content |
| Workspace rail | Orphan "Stage: Discovery" line repeated the status chips | Removed |
| Mobile messages, proposal | Long rule keys and the demo-pricing label pushed the page 6–13 px sideways | Section titles and the label wrap; long words break |

## Pass 4 (screenshots from run 52803874290)

| Screen | Finding | Fix (commits 2657f41, 0f98b1b, 89311ff), verified in run 52810235854 |
|---|---|---|
| Header at tablet and mobile | Brand flush to the left edge (nav `padding: 8px 0` shorthand), and at tablet the last nav link was clipped: the rule moved the `<ul>`, but the flex item is the `<nav>` | Vertical padding only; `.nav > nav` takes its own row; tighter phone links |
| Workspace list on phones | Titles wrapped to five lines beside the status chip | Status sits under the title below 720 px |
| Rule console | Pass-3 column rule pushed the actions column out of view | Only priority, version, status and actions hug content |
| Tables on phones | Scrollable tables were not keyboard reachable (axe `scrollable-region-focusable`); the sr-only "Actions" header escaped the scroller and widened the page 315 px | Tables are focusable named regions; `.table-wrap` is the containing block |

Result in run 52810235854: axe 0 violations of any impact on 68 page states; no overflow or clipped text on 15 screens × 3 breakpoints.

Open items carried from pass 4 were all fixed in pass 5 below.

## Pass 5 (30 Dec 2026 evening, screenshots from CI runs 52829394175 and 52832235165)

Each item is now asserted by e2e (`Design: …` check, `Workflow <family>` runs, the responsive select check), not only
eyeballed.

| Screen | Finding | Fix | Asserted by |
|---|---|---|---|
| Landing hero at 1440 | Right half of the hero was empty | A live "How discovery adapts" panel, rendered from the published education question set and pathways: each answer to Q1, the pathway it routes to, its follow-up question count, roadmap stages and effort (estimate); "Not sure" stays unknown. Built from the existing tokens (line, surface, mono eyebrow, fictional label); hidden on phones so the question stays the first screen | `preview in the right half of the content column`, `preview routes "No, not yet" to the configured pathway` |
| Journey / proposal | Status shown twice ("Commercial review" chip in the header + "In review" badge) | The journey stage appears once, as the stepper with a current-stage dot; the proposal has one chip ("In commercial review"); same blue tone for both | `no status chip in the journey header`, `exactly one status chip on the proposal` |
| Toasts | Fixed to the viewport corner, outside the 1200px column | Anchored to the right edge of the content column (inside its gutter); full width on phones; shadow so a toast over the rail stays separate | `toast right edge … within the content column`, `mobile toast inside the viewport` |
| Rule console | Rule names wrapped to 3–5 lines; Publish clipped at the table edge; Disable / Roll back stacked into tall rows | Trigger moved under the rule name with its id; the rule column takes the free width; actions on one line | `rule name column ≥ 200px`, `rule table fits its panel at 1440` |
| Simulator | "Customer on a retention jour…" clipped in the select | Short option labels plus the full synthetic context under the select; unpublished drafts say so instead of "v0" | `simulator options fit the select`; generic select check on every screen × breakpoint |
| Journey tabs on phones | No sign that more tabs exist | Fade and chevron on the side with more tabs; the current tab is scrolled into view (strip only, never the page) | `right-edge fade visible while more tabs are off-screen`, fade clears at the end |
| Recommendation | "On track" chip read as delivery status | "Evidence complete / needs validation / insufficient": says what it measures | `recommendation chip says what it measures` |
| Outcome meter | Clamped at 100 %: 89 days against a 30-day target looked like "met" | Scale spans baseline → target and stretches to the actual, with a target mark; status "Target exceeded"; below-baseline shown in risk colour | unit `meter scale…`; `target mark sits inside the track…`, `status says target exceeded` |
| Proposal returned / declined | No explanation for the author | Callout with the reviewer's comment and what happens next; portal message to the author | `author told why (portal message)` |
| Full-page captures | Sticky header drawn half-way down the page (screenshot taken mid-scroll) | Scroll to top before full-page captures | screenshots 10, 16–18 |

Round 1 (run 52829394175) found: rule actions stacking into tall rows, toasts blending into the rail panels, the
withdraw button indented as a ghost button, two tones for "commercial review", "v0" for an unpublished draft. Fixed
in commit 03fe0bd. Round 2 (run 52832235165, commit 03fe0bd) checked the same screens again: rule rows now one line of actions,
toasts separated from the rail, one tone for review status, mobile tab hint visible with the current tab in view. Not
changed (rounds used up), recorded for the next pass:
- Outcome meter: the "Target" label stays at the right end of the scale while the target mark moves inward when the
  actual is beyond target; the label should sit under the mark.
- Rule console: rows with one action ("Disable") right-align it while rows with two start further left; a fixed
  actions column would line them up.
- History rail: a long "approver · requested changes vN" line pushes the time onto its own line.

## M10 (30 Dec 2026 night): engagement components, evidence view, persona experiences, rule preview

Screens: `screenshots/m10/<browser>/` from the e2e-m10 run (persona overviews ×6, toggletip, checklist, banner,
notification and card, in-app notice, consultant notice, website consent before/after, rule preview with reasons,
evidence view, and `bp-{desktop,tablet,mobile}-{prospect,approver,evidence,rules}`). Each fix below is asserted by
e2e-m10 `Responsive …` where it can be measured.

### Round 1 (screenshots of run 52848550220, fixed in b7166ce)
| Screen | Finding | Fix |
|---|---|---|
| Evidence filters at desktop | "Any outcome" clipped in the closed select | Selects sized to their longest option |
| Engagement notifications / emails | Notification and email rules showed a placement they do not use | Placement applies to in-page slots only |
| Rule preview | Selected result did not name the rule | Rule name as the heading, id and version under it |
| Evidence outcome | Outcome read as a delivery status | Outcome chips in their own tones (selected, fallback, simulated) |
| Evidence table | Unbounded list | Latest 50 rows, with a note to narrow the filters |
| Workspace | "New objective" shown to roles that cannot author; duplicate first-step CTA | Only for authors; one first-step CTA |

### Round 2 (screenshots of run 52850708857, fixed in 41d0b85 and checked again on run 52853576986)
| Screen | Finding | Fix | Asserted by |
|---|---|---|---|
| Evidence table, tablet and phone | Eight columns crushed into one-word lines; rule ids broken mid-word; "Completed" cut off at 834 px | Below 900 px each decision is a card: when/trigger and rule/version side by side, outcome and reasons, journey, then four counters, each with its own mono label; the header row stays in the accessibility tree | `table fits its panel` at 1440 / 834 / 390 |
| Rule console, phone | Status and actions were off-screen inside the scroller | Below 720 px each rule is a card: name and id, then priority, published and status with labels, then actions | `table fits its panel` at 1440 and 390 |
| Rule console, desktop | One-action rows right-aligned "Disable" while two-action rows started further left (open item from pass 5) | Actions left-aligned in their column | screenshots |
| Evidence filters | Selects 44 px with body-size text next to 32 px Apply/Reset buttons | Filter controls and actions share a 40 px baseline; option text at table size | screenshots |
| Evidence reasons | "Why (1 rules considered)" | Singular and plural | `"1 rule", not "1 rules"` |
| Prospect overview | Every journey row repeated its title in the meta line ("Lower cost to serve · Lower cost to serve · …"); every row tagged Focus | The objective label shows only when the customer's own wording differs; Focus shows only when some rows are not in a focus stage (the ordering note still explains the order) | `journey rows repeat their title` check |
| Consultant pilot metrics | "1440.0 min" | Durations in min, h or d | screenshots |
| AE overview | A side card only said "Full catalogue in the main column" | Removed; the catalogue module itself carries the content rule | e2e S5 (`content-card` rule) |

Checked and kept: the toggletip popover overlaps the empty state below it (it is a transient, dismissable layer with
focus management); the phone navigation scrolls horizontally like the journey tabs; the AE overview still offers three
routes to an objective (next step, suggested card, empty state). Open for the next pass:
- AE overview: three routes to the same first step; the empty state could defer to the next-step card.
- Evidence filters wrap to a second row at 1440 because the rule select is sized to the longest rule id.
- Rule cards on phones: the first ghost action sits 10 px in from the labels above it.

## Screens the screenshot run will capture (`screenshots/preview/`, 1440px unless noted)
`01-landing-objective-first`, `02-discovery-runner`, `03-workspace-overview`, `04-app-shell-navigation`, `05-toast-submitted-for-review`, `06-discovery-inline-validation-error`, `07-recommendation`, `08-proposal-in-review`, `09-not-available-cross-org`, `10-delivery-outcomes`, `11-approval-queue`, `12-rule-console-simulation`, and `bp-{desktop,tablet,mobile}-{landing,workspace,journey}`.

Pass 5 adds `16-proposal-returned-for-changes`, `17-proposal-declined`, `18-delivery-beyond-target`, `19-landing-hero-preview`, `20-journey-tabs-mobile-hint` (390px) and `21-rule-console`. The current set in `docs/screenshots/` is the evidence artifact of run 52832235165 (68 PNGs).

M10 adds `docs/screenshots/m10/` (Chromium set, 1200 px, 8-bit) and `docs/screenshots/m10/{firefox,webkit}/` samples, from the evidence artifact of run 52855775438.

## M11 (31 Dec 2026): open nits closed

Screens from the evidence artifacts of run 52893907044 (`evidence`, `evidence-admin`).

| Screen | Finding | Fix | Checked by |
|---|---|---|---|
| Conversation | A "Saved: …" bubble repeated the answer the answered pair above already shows | Bubble removed; the pair (question, answer, Change) is the confirmation | screenshot `m11/chromium/chat-switch` |
| Payload admin, rule saved | A stray red toast behind the success toast | It was the real, expected error toast of the preceding invalid-save test (Sonner keeps error toasts until closed); e2e-admin checks it is that error and closes it before the valid save | e2e-admin 16/16; screenshot `admin-rule-config` |
| Outcome meter beyond target | "Target" label at the scale's right end while the mark moved inward | Label centred under the mark (kept 12 % off the edges) | screenshot `preview/18-delivery-beyond-target` |
| History rail | A long "approver · requested changes vN" line pushed the time onto its own line | The time keeps its line; the text wraps in its own column | screenshot only |
| Rule cards on phones | The first ghost action sat 10 px in from the labels above it | Offset by the ghost button's own padding below 720 px | screenshot only |
