# ADR 0004: GitHub Actions is the authoritative test environment

Status: Accepted (30 Dec 2026).

## Context
The build sandbox reset three times on 30 Dec 2026. Each reset wiped `/tmp`, the local Postgres cluster, installed packages, and any file being written at that moment. Long `npm ci` runs coincided with two of the hangs.

## Decision
Every check that produces evidence runs in CI (`.github/workflows/ci.yml`) on a throwaway Postgres 17 service, the same pattern as the website's CI. A test counts as passed only when it passed in a CI run whose id is recorded in docs/MILESTONES.md. Local runs are for quick feedback only and are reported as local.

## Consequences
- The feedback loop is slower, but the evidence is reproducible and survives sandbox resets.
- Screenshots are uploaded as CI artifacts.
