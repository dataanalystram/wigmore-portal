# HANDOFF: Wigmore Portal (30 Dec 2026, ~18:20 GMT)

Repo: https://github.com/dataanalystram/wigmore-portal (public), branch `main`. All work is pushed. GitHub is the only durable copy, because the sandbox workspace rolls back on resets.

## State
- **M0–M8 done.** CI run **52810235854** on `89311ff`: secrets-scan, dependencies, static-analysis and test all green. Real counts are in `docs/MILESTONES.md`; traceability in `docs/REQUIREMENTS-CHECKLIST.md`; screenshot review in `docs/DESIGN-REVIEW.md`; screenshots in `docs/screenshots/`.
- Counts in that run: unit 35/35, guard 5/5, DB as `portal_app` 24/24, bundle scan 84 files clean, persona sign-in on the production build 404/404, e2e 29/29 (axe 0 violations on 68 page states, id crawler 0 duplicates on 68), e2e-faults 3/3.
- New in M8: rate limiter trusts `x-real-ip` / `x-forwarded-for` only with `PORTAL_TRUSTED_PROXY=enabled` (default off) and keys signed-in callers by session principal; milestone and outcome writes answer 404 for other-org and nonexistent ids alike.

## Constraints
- **The build sandbox can't run `next build`, `npm ci` or e2e** (OOM, exit 137). CI is the test environment (`docs/adr/0004`). Push, then read the `test` job and the `evidence` artifact.

## Next steps
1. Open design items at the end of `docs/DESIGN-REVIEW.md` (rule console columns, simulator select, phone tab hint, recommendation chip, outcome meter beyond target).
2. Add an HTTP security-header check to CI.
3. When deploying behind a proxy, set `PORTAL_TRUSTED_PROXY=enabled` only if that proxy overwrites `x-real-ip` or appends to `x-forwarded-for`.

## Decisions to escalate (Requires Mark or the product owner)
- Keycloak realm and client `wigmore-portal`, with `portal-*` roles.
- The ontology contract (Axiom, Neo4j).
- The workflow runtime (LangGraph).
- An email adapter, with DPO retention and consent wording.
- Real packages and pricing, and an approval authority matrix.
- Hosting (https, `__Host-` cookies).
- Upgrading Next to 16.5.2 together with the website (`docs/adr/0003`). Five December advisories are accepted in `scripts/audit-check.mjs` until 2027-01-31 with written reasons.
