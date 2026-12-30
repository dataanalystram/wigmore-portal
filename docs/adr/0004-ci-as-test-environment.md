# ADR 0004: Where tests run and what counts as evidence

Status: Accepted (30 Dec 2026). Revised the same day after the first CI run.

## Context
- The build sandbox reset at least four times on 30 Dec 2026. Each reset wiped `/tmp`, Postgres, installed packages and recently written workspace files. GitHub was the only durable copy.
- The first GitHub Actions run (run 52776194721, commit d8615a0) **never started any job**. GitHub's annotation reads: *"The job was not started because recent account payments have failed or your spending limit needs to be increased."*
- Fixing that is a billing or spending change on Ram's GitHub account. Per prompt §25 and §28, this agent does not make that change.

## Decision
1. `.github/workflows/ci.yml` stays in the repository as the authoritative pipeline. It mirrors the website's jobs: gitleaks, the audit gate, Semgrep, tsc, unit, guard, verified migrations, seed, DB tests as `portal_app`, a production-profile build with a bundle scan and a persona 404 check, and an E2E build with Playwright, axe and screenshots. It runs as soon as Actions billing is restored (**Requires Ram**).
2. Until then, the same commands run **locally in the sandbox** (Postgres from Debian packages, Node 22).
3. Every local result is recorded with:
   - the date and time;
   - the commit;
   - the Postgres version (the sandbox has 17 or 18 depending on the image; CI pins 17);
   - the raw output, saved under `docs/evidence/`.
4. Nothing is described as a CI pass until a GitHub run actually passes.

## Consequences
- Evidence is real but local. Scans that need downloads (gitleaks binary, Semgrep via pipx) are run locally where the sandbox allows it, or reported as not run.
- `docs/MILESTONES.md` labels every result as **local** or **CI**.
