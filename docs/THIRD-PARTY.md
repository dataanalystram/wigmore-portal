# Third-party code, patterns and design references

## Code dependencies (package.json)
They are the same packages and versions as the Wigmore website unless a note says otherwise.

| Package | Version | Licence | Why |
|---|---|---|---|
| next | 16.4.5 | MIT | App framework, the site's pin (see docs/adr/0003 for the Dec 2026 advisories) |
| react / react-dom | 19.2.6 | MIT | UI |
| payload, @payloadcms/db-postgres, @payloadcms/next, @payloadcms/ui | 3.90.2 | MIT | Configuration and content (Payload owns configuration) |
| graphql | 16.14.2 | MIT | Payload peer dependency (GraphQL API disabled) |
| pg | ^8.20.0 (8.23.1 locked) | MIT | Portal schema access as `portal_app` |
| jose | 6.2.15 | MIT | Sealed session cookie and OIDC token verification |
| server-only | ^0.0.1 | MIT | Same as the site |
| tsx / typescript / @types/* | site pins | MIT / Apache-2.0 | Scripts and tests |
| playwright (dev) | 1.56.1 | Apache-2.0 | E2E. The site's CI uses the same version in /tmp. |
| @axe-core/playwright (dev) | 4.14.0 | MPL-2.0 | Accessibility checks, as in the site |
| @types/pg (dev) | 8.15.6 | MIT | Types |

zod is intentionally **not** a dependency (docs/adr/0001).

## Code copied from the Wigmore website (same owner)
- `src/lib/logRedact.ts`: verbatim.
- `src/lib/uuidv7.ts`: verbatim.
- `src/lib/publicRateLimit.ts`: adapted to take `Headers` instead of a Payload request.
- `scripts/audit-check.mjs`, `scripts/security/client-bundle-scan.sh`, `ci/migrate-verified.sh` and `.github/workflows/ci.yml`: adapted.
- Token values in `src/app/(portal)/portal.css`: verbatim from `src/app/(frontend)/styles.css`.
- The pattern in `src/auth/keycloak.ts` mirrors `src/governance/wigmoreId.ts`.

## UI pattern references (no code copied)
Every item below was studied for anatomy and behaviour, then **implemented from scratch** in token CSS and plain React, with no Tailwind, no icon libraries and no animation libraries. No source files were fetched. 21st.dev component sources require an account and API key and are Tailwind-based, so nothing was installed from 21st.dev. Licences are recorded as published on the pages on 30 Dec 2026.

| Portal element | Reference | Source URL | Licence (as published) | What was taken |
|---|---|---|---|---|
| Discovery stepper (line fills, dot set) | transitions.dev "Stepper progress" | https://transitions.dev/transitions/stepper-progress/ | Site terms (library itself free tier); pattern only | Fill animation order; `transform: scaleX` progress bar, 300 ms |
| Stepper anatomy (complete, current, upcoming; jump back to completed) | 21st.dev Stepper by ebnsina; Stepper by kevingirelli (@delego) | https://21st.dev/@ebnsina/components/stepper.md · https://21st.dev/@kevingirelli/components/stepper.md | MIT (per component page) | Step states and "go back to a completed step": our question list lets you jump to an answered question |
| Skeleton to content | transitions.dev "Skeleton loader and reveal" | https://transitions.dev/transitions/skeleton-loader-and-reveal/ | pattern only | Skeleton matching final geometry (`workspace/loading.tsx`) |
| Sliding tab indicator | transitions.dev "Tabs sliding" | https://transitions.dev/transitions/tabs-sliding/ | pattern only | Underline indicator (`scaleX`, 220 ms) on journey tabs |
| Toast | transitions.dev "Toast open/close"; 21st.dev Toast by kevingirelli | https://transitions.dev/transitions/toast-open-close/ · https://21st.dev/@kevingirelli/components/toast.md | MIT (21st page) / pattern | Rise, fade and slight scale; `role=status` live region; three-deep cap |
| Button loading with locked width | transitions.dev "Button loading" | https://transitions.dev/transitions/button-loading/ | pattern only | Label hidden behind the spinner, width preserved (`data-loading`) |
| Error shake | transitions.dev "Error state shake" | https://transitions.dev/transitions/error-state-shake/ | pattern only | 280 ms shake on validation failure (disabled with reduced motion) |
| Keyboard-only focus ring | transitions.dev "Focus ring" | https://transitions.dev/transitions/focus-ring/ | pattern only | `:focus-visible` only (already the site rule) |
| Approval queue rows | affectUI "Agent Inbox" (MIT free item listing) | https://www.affectui.com/ | MIT for free items; pattern only | Calm list rows with status and an open-to-review action |
| Two-line status cards | BoardUI dashboard cards; affectUI "Agent Health Card" | https://boardui.com/ · https://www.affectui.com/ | BoardUI free tier MIT (GitHub); pattern only | Label, value and one-line context; no chart chrome |
| Data table | BoardUI "Data table" | https://www.boardui.com/components/data-table | MIT free tier; pattern only | Mono uppercase headers, 1px row rules |
| Shared buyer workspace and mutual plan | Dock | https://www.dock.us/features/mutual-action-plan | product reference | Journey page as one shared room; milestones with owner side and dates |
| Engagement qualification, frequency and throttling | Gainsight PX; Pendo | https://support.gainsight.com/docs/in-app-engagement-qualification-scope · https://support.pendo.io/hc/en-us/articles/360031864452 | product docs | Rule frequency caps, placements, deterministic ordering |

Galleries consulted for direction (verified official sites, 30 Dec 2026): inspora.design, affectui.com, horizonx.so, landdding.com, bencho.dev, 60fps.design, boardui.com, transitions.dev, designeer.xyz, vibrant.design, stylemoth.com, recent.design, 21st.dev, and the GSAP showcase (gsap.com/showcase). They informed restraint (line grids, mono meta, a single accent) and the motion choices above. No layouts were copied.
