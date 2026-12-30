# ADR 0004: Where tests run and what counts as evidence

Status: Accepted (30 Dec 2026). Revised the same day after the first CI run, and again on 30 Dec 2026 (account details removed; the repository is public).

## Context
- The build sandbox reset at least four times on 30 Dec 2026. Each reset wiped `/tmp`, Postgres, installed packages and recently written workspace files. GitHub was the only durable copy.
- The sandbox (~1.8 GB RAM) cannot run `npm ci`, `next build` or the browser end-to-end suite (out of memory, exit 137).
- The first GitHub Actions run on this repository never started any job, because of an account-level Actions setting outside the repository. Changing account settings is outside this agent's remit (prompt §25 and §28); the owner resolved it and CI has run on every push since.

## Decision
1. `.github/workflows/ci.yml` is the authoritative pipeline and the test environment. It mirrors the website's jobs: gitleaks, the audit gate, Semgrep, tsc, unit, guard, verified migrations, seed, DB tests as `portal_app`, a production-profile build with a bundle scan, a persona 404 check and an HTTP security-header/CSP check, and an E2E build with Playwright, axe, a console-error check and screenshots.
2. Commands that the sandbox can run (unit, guard, migrations, seed, DB tests against a local Postgres) may also run locally; their raw output is kept under `docs/evidence/` with the date, commit and Postgres version.
3. Nothing is described as a CI pass until a GitHub run actually passes; every claim cites the run id and job.

## Consequences
- Builds and browser tests are verified only in CI.
- `docs/MILESTONES.md` labels every result as **local** or **CI**.
