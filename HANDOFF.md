# HANDOFF: Wigmore Portal (30 Dec 2026, ~15:55 GMT)

Repo: https://github.com/dataanalystram/wigmore-portal (private), branch `main`. All work is pushed. GitHub is the only durable copy, because the sandbox workspace rolls back on resets.

## State
- **M0–M7 implemented.** M8 is partial. Per-milestone reports with real counts are in `docs/MILESTONES.md`; traceability is in `docs/REQUIREMENTS-CHECKLIST.md`.
- **Verified locally** (raw output in `docs/evidence/`):
  - tsc: 0 errors
  - unit: 34/34
  - guard: 5/5
  - migrations verified (1 Payload + 3 portal; `portal_app` NOSUPERUSER, NOBYPASSRLS; RLS forced on every table)
  - seed: OK
  - DB/integration as `portal_app`: 24/24
- **Written but NOT run:**
  - `scripts/e2e.mjs`: 8 scenarios plus negatives, axe, 3 breakpoints, reduced motion, id/test-id crawler, screenshots to `screenshots/preview/`
  - the CI build steps: production-profile build, bundle scan, persona-404 check
  - npm audit gate, gitleaks, Semgrep

## Blockers (need a person)
1. **GitHub Actions does not start jobs.** The annotation on run 52776194721 reads: "recent account payments have failed or your spending limit needs to be increased". **Ram:** fix billing for `dataanalystram`, then re-run the `ci` workflow (workflow_dispatch is enabled).
2. **The build sandbox can't run `next build` or `npm ci`.** Both were OOM-killed (exit 137). The sandbox is shared with other workloads: its root filesystem is RAM-backed and was 87–100 % full, leaving roughly 150–700 MB of RAM free. Run locally or in CI instead.

## Exact next steps (once 1 or 2 clears)
```bash
npm ci && npx payload generate:importmap
bash ci/migrate-verified.sh && npx tsx src/seed/seed.ts
PORTAL_ENV=production npx next build && bash scripts/security/client-bundle-scan.sh .next/static production
rm -rf .next && PORTAL_DEV_PERSONAS=enabled PORTAL_ENV=ci npx next build
npx tsx src/seed/seed.ts && (PORTAL_DEV_PERSONAS=enabled PORTAL_ENV=ci npx next start -p 3000 &) && npx playwright install chromium && node scripts/e2e.mjs
node scripts/audit-check.mjs
```
Then:
1. Fix whatever the e2e run finds. Expect selector and timing fixes on first contact: the UI has never been rendered.
2. Commit `screenshots/preview/*.png`.
3. Run the screenshot pass in `docs/DESIGN-REVIEW.md`.
4. Update MILESTONES and REQUIREMENTS-CHECKLIST with the real counts.

Open design items: replace the inline margins on the landing page with classes; add a journey-page skeleton; add a keyboard hint on the runner.

## Decisions to escalate (Requires Mark/Ram)
- Keycloak realm and client `wigmore-portal`, with `portal-*` roles.
- The ontology contract (Axiom, Neo4j).
- The workflow runtime (LangGraph).
- An email adapter, with DPO retention and consent wording.
- Real packages and pricing, and an approval authority matrix.
- Hosting (https, `__Host-` cookies).
- Upgrading Next to 16.5.2 together with the website (`docs/adr/0003`). Five December advisories are accepted in `scripts/audit-check.mjs` until 2027-01-31 with written reasons.
