# Design self-review

Ram's checklist, applied twice: once before closing M1 and once before M8.

**Honest status:** both passes were **code and markup reviews**. The screenshot comparison at 3 breakpoints could not be done: the production build is OOM-killed in the shared sandbox, and GitHub Actions is blocked by billing (docs/MILESTONES.md, M8). `scripts/e2e.mjs` captures every screenshot listed below as soon as a build runs.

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

## Screens the screenshot run will capture (`screenshots/preview/`, 1440px unless noted)
`01-landing-objective-first`, `02-discovery-runner`, `03-workspace-overview`, `04-app-shell-navigation`, `05-toast-submitted-for-review`, `06-discovery-inline-validation-error`, `07-recommendation`, `08-proposal-in-review`, `09-not-available-cross-org`, `10-delivery-outcomes`, `11-approval-queue`, `12-rule-console-simulation`, and `bp-{desktop,tablet,mobile}-{landing,workspace,journey}`.

**None of these can be captured right now.** Every screen needs a running Next build, and the build is killed for memory in this sandbox.
