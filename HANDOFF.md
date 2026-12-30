# HANDOFF: Wigmore Portal (30 Dec 2026, ~21:15 GMT)

Repo: https://github.com/dataanalystram/wigmore-portal (public), branch `main`. All work is pushed. GitHub is the only durable copy, because the sandbox workspace rolls back on resets.

## State
- **M0–M9 done.** CI run **52832235165** on `03fe0bd` (last code change): secrets-scan, dependencies, static-analysis and test all green. The docs and screenshot commit after it has its own CI run. Real counts are in `docs/MILESTONES.md`; the workflow, state machines, hand-offs and gap table in `docs/WORKFLOW.md`; traceability in `docs/REQUIREMENTS-CHECKLIST.md`; screenshot review in `docs/DESIGN-REVIEW.md`; screenshots in `docs/screenshots/`.
- Counts in run 52832235165: unit 37/37, guard 5/5, DB as `portal_app` 25/25, headers-check 174/174, bundle scan 84 files clean, persona sign-in on the production build 404/404, e2e 35/35 (4 continuous workflow runs, one per objective family; axe 0 violations on 68 page states; id crawler 0 duplicates on 68; 0 console errors besides 9 expected 404 lines), e2e-faults 3/3.
- New in M9: decline / withdraw / new draft after close; migration 004 (terminal proposals, review rows); Measure stage; acceptance next action; per-request nonce CSP; design pass 5.

## Constraints
- **The build sandbox can't run `next build`, `npm ci` or e2e** (OOM, exit 137). CI is the test environment (`docs/adr/0004`). Push, then read the `test` job and the `evidence` artifact.
- The repository is public: fictional data only; no transcript text, real names or internal addresses.

## Next steps
1. Open design items at the end of pass 5 in `docs/DESIGN-REVIEW.md` (target label under the meter mark, fixed actions column in the rule console, history line wrapping).
2. The "Requires Mark" rows of the gap table in `docs/WORKFLOW.md` §6.
3. When deploying behind a proxy, set `PORTAL_TRUSTED_PROXY=enabled` only if that proxy overwrites `x-real-ip` or appends to `x-forwarded-for`.

## Decisions to escalate (Requires Mark or the product owner)
- Keycloak realm and client `wigmore-portal`, with `portal-*` roles.
- The ontology contract (Axiom, Neo4j) and the workflow runtime (LangGraph).
- An email adapter, with DPO retention and consent wording; audit-row retention.
- Real packages and pricing, an approval authority matrix, whether customers can decline an approved version, and whether a decline closes the journey.
- Whether consultant sign-off on unknown answers is mandatory before submission; journey closure criteria; AE-desk-to-customer journey transfer; a "request help" routing queue for prospects.
- Hosting (https, `__Host-` cookies).
- Upgrading Next to 16.5.2 together with the website (`docs/adr/0003`). Five December advisories are accepted in `scripts/audit-check.mjs` until 2027-01-31 with written reasons.
