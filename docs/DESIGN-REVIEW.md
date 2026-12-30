# Design self-review

The product owner's design checklist, applied: once before closing M1 and once before M8.

**Status:** passes 1–2 were code and markup reviews. Passes 3–4 below were done on real Chromium screenshots from CI (evidence artifact), reviewed one by one; final screenshots are from run 52810235854 and live in `docs/screenshots/`.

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

Still open (not fixed; the two design rounds are used up):
- Rule console: the rule name column is still narrow at 1440; moving the trigger under the rule name would free it.
- The scenario select in the simulator truncates its label ("Customer on a retention jour…").
- Journey tabs scroll sideways on phones with no visual hint that more tabs exist.
- The recommendation shows an "On track" chip next to the pathway title, which reads as delivery status; it should say what it measures (evidence confidence).
- The outcome meter clamps at 100 %, so "Actual 89 days" against a 30-day target looks the same as exactly met.

## Screens the screenshot run will capture (`screenshots/preview/`, 1440px unless noted)
`01-landing-objective-first`, `02-discovery-runner`, `03-workspace-overview`, `04-app-shell-navigation`, `05-toast-submitted-for-review`, `06-discovery-inline-validation-error`, `07-recommendation`, `08-proposal-in-review`, `09-not-available-cross-org`, `10-delivery-outcomes`, `11-approval-queue`, `12-rule-console-simulation`, and `bp-{desktop,tablet,mobile}-{landing,workspace,journey}`.

All of these, plus `bp-{desktop,tablet,mobile}-*` for 15 screens and `15-error-state-*`, were captured in run 52810235854 (62 PNGs in `docs/screenshots/`).
