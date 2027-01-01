# HANDOFF: Wigmore Portal (31 Dec 2026, evening, M11)

Repo: https://github.com/dataanalystram/wigmore-portal (public), branch `main`. All work is pushed. GitHub is the only durable copy, because the sandbox workspace rolls back on resets.

## State
- **M0–M11 closed out** on branch `m11` (PR #2, ready for review, **not merged**; `main` is at the M10 merge). Final CI run **53049168612** on `4c4bff3`: all nine jobs green (`test`, `e2e-admin`, `compose-smoke`, `e2e-xbrowser (firefox)`, `e2e-xbrowser (webkit)`, `migration-snapshot`, `static-analysis`, `dependencies`, `secrets-scan`). Per-milestone status and CI evidence: `docs/MILESTONES.md`; requirement rows: `docs/COVERAGE-MATRIX.md` and `docs/REQUIREMENTS-CHECKLIST.md`.
- Partial: on WebKit, one reload step of `Runner controls` runs as a goto of the same URL (Playwright 1.56.1 WebKit crash, fixed upstream from 1.57; the stack is pinned). Remove the workaround in `scripts/e2e.mjs` when Playwright is upgraded.
- UNTESTED: real Keycloak, real reverse proxy/TLS, real email, real Safari and devices, screen reader, file uploads.

## Constraints
- **The build sandbox can't run `next build`, `npm ci` or e2e** (OOM, exit 137). CI is the test environment (`docs/adr/0004`). Push, then read the jobs of the run (`test`, `e2e-admin`, `e2e-xbrowser (firefox|webkit)`, `compose-smoke`, …) and the `evidence*` artifacts.
- The repository is public: fictional data only; no transcript text, real names or internal addresses.

## Next steps
1. Review and merge PR #2 (Ram's approval).
2. Upgrade Playwright to ≥ 1.57 when the stack is unpinned, then drop the WebKit reload workaround and the non-gating `scripts/webkit-crash-repro.mjs` step.
3. The "Requires Mark" rows of `docs/DECISION-REGISTER.md` (tiers 1–3 first) and of the gap table in `docs/WORKFLOW.md` §6.
4. When deploying behind a proxy, set `PORTAL_TRUSTED_PROXY=enabled` only if that proxy overwrites `x-real-ip` or appends to `x-forwarded-for`.

## Decisions to escalate (Requires Mark or the product owner)
- Keycloak realm and client `wigmore-portal`, with `portal-*` roles.
- The ontology contract (Axiom, Neo4j) and the workflow runtime (LangGraph).
- An email adapter, with DPO retention and consent wording; audit-row retention.
- Real packages and pricing, an approval authority matrix, whether customers can decline an approved version, and whether a decline closes the journey.
- Whether consultant sign-off on unknown answers is mandatory before submission; journey closure criteria; AE-desk-to-customer journey transfer; a "request help" routing queue for prospects.
- Hosting (https, `__Host-` cookies).
- Upgrading Next to 16.5.2 together with the website (`docs/adr/0003`). Five December advisories are accepted in `scripts/audit-check.mjs` until 2027-01-31 with written reasons.
