# Wigmore Portal (prototype)

An outcome-driven customer portal. It starts from *"What would you like to achieve today?"*, runs adaptive discovery from versioned Payload configuration, and makes explainable recommendations. From there it builds a roadmap and a governed **draft** proposal, then carries the same journey into delivery and outcome evidence.

All organisations, people, prices and results here are **fictional**. This is a prototype: it is not deployed, and production authentication (Keycloak realm/client) is not configured.

## Stack
Same versions as the Wigmore website: Next 16.4.5, Payload 3.90.2, React 19.2.6, TypeScript 5.7.3, Postgres 17, jose 6.2.15, Node 22.
- Styling is token CSS extending the site's tokens (no Tailwind).
- Tenant data lives in a separate `portal` schema with Postgres RLS, accessed through the non-privileged role `portal_app`.

## Run locally

**A. Everything in Docker Compose (Postgres 17 + the app; the same steps as CI job `compose-smoke`).**
```bash
# The compose file has no secrets of its own: put three in a gitignored .env beside it.
printf 'PAYLOAD_SECRET=%s\nPORTAL_SESSION_KEY=%s\nPORTAL_APP_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
docker compose up -d --build                 # builds the app image (dev personas enabled, PORTAL_ENV=local)
docker compose exec app sh -c 'npx payload migrate && npx tsx scripts/portal-migrate.ts && npx tsx src/seed/seed.ts'
docker compose down -v                       # when finished (drops the database volume)
```

**B. The app with npm, against the compose database (or any Postgres 17).**
```bash
docker compose up -d db
cp .env.example .env.local && set -a && . ./.env.local && set +a
npm ci                                       # also copies Monaco to public/vendor (postinstall) for the Payload admin
npx payload generate:importmap
bash ci/migrate-verified.sh                  # Payload migrations + portal SQL (RLS) + verification
npx tsx src/seed/seed.ts                     # fictional demo data (idempotent)
PORTAL_DEV_PERSONAS=enabled npm run build && npm start
```
Open http://localhost:3000. Use **Sign in → Demo personas**. The persona switcher only exists in builds made with `PORTAL_DEV_PERSONAS=enabled`, and `next.config.mjs` refuses to build with it when `PORTAL_ENV=production`. The Payload admin is at `/admin` (seeded admin `SEED_ADMIN_EMAIL`, with the password you set in `SEED_ADMIN_PASSWORD` before seeding).

## Tests
| Command | What |
|---|---|
| `npx tsc --noEmit` | Types |
| `npx tsx --test scripts/unit-test.ts` | Engine: branching, validation, rules, ranking, fallback, recommendations, commercial transitions, outcomes, validator |
| `npx tsx --test scripts/guard-test.ts` | Dev persona switcher cannot be built for production; session sealing |
| `npx tsx --test --test-concurrency=1 scripts/db-test.ts` | RLS, IDOR, approvals, immutability, revisions, transactions, rule versioning, dedupe, idempotency, run as `portal_app` |
| `node scripts/e2e.mjs` | Playwright: 8 scenarios plus negatives, one continuous workflow run per objective family, axe, breakpoints, reduced motion, id crawler, console-error check, screenshots (needs `next start`); `E2E_BROWSER=firefox` or `webkit` for the other engines |
| `node scripts/e2e-m10.mjs` / `node scripts/e2e-m11.mjs` | Personalisation and engagement (M10; `E2E_SUITE=core` for the cross-browser subset); conversation, outcome verification, evidence chain, assigned actions, website demo (M11) |
| `node scripts/e2e-admin.mjs` | The real Payload admin UI: configure, validate, simulate, publish, version and restore an experience (needs the seeded admin password) |
| `npx tsx --test scripts/contract-test.ts` | Ports against the local adapters (OIDC with a local JWKS, fake workflow runtime) |
| `BASE=http://localhost:3000 node scripts/security/headers-check.mjs` | HTTP security headers and nonce CSP over the wire (needs a production-profile `next start`) |
| `node scripts/audit-check.mjs` | npm audit gate (same as the site) |

CI (`.github/workflows/ci.yml`) runs all of the above, plus gitleaks, Semgrep, a production-profile build, a bundle scan, a persona-404 check and the headers check. It also runs the e2e suites in Chromium (and the legacy and core suites in Firefox and WebKit), the Payload admin UI suite, a Docker Compose smoke test and a migration snapshot check. Final run for M0–M11: 53049168612, all nine jobs green (docs/MILESTONES.md).

## Docs
- `docs/WORKFLOW.md`: the end-to-end workflow, state machines, persona hand-offs and the gap table against the sources.
- `docs/M0-CHECKPOINT.md`: design checkpoint, architecture, ERD, access matrix, threat model, deviations from the V3 board.
- `docs/DECISIONS.md` and `docs/adr/`: decisions with their sources.
- `docs/MILESTONES.md`: per-milestone reports with real test counts.
- `docs/REQUIREMENTS-CHECKLIST.md`: traceability.
- `docs/DESIGN-REVIEW.md`, `docs/THIRD-PARTY.md`, `docs/evidence/`, `HANDOFF.md`.

## Known production dependencies (Requires Mark)
- Keycloak realm/client `wigmore-portal` with `portal-*` roles and organisation claims.
- Axiom ontology and workflow contract (Neo4j/Rosetta); LangGraph or the agreed runtime.
- An email provider adapter, with DPO-approved retention and consent wording.
- Real packages and pricing; hosting with https (so the cookie becomes `__Host-`).
- Upgrade Next to 16.5.2 together with the website (docs/adr/0003).
