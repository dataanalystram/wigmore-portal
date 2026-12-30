# ADR 0003: Stay on Next 16.4.5 (the site's pin) despite the December 2026 advisories; mitigate and escalate

Status: Accepted with escalation, **Requires Mark** (30 Dec 2026).

## Context
The Next.js December 2026 security release (https://nextjs.org/blog/december-2026-security-release, 15 Dec 2026) patches several issues in **16.5.2**. Our pin is 16.4.5, the same as the website.

| Advisory | Precondition | Portal exposure |
|---|---|---|
| GHSA-4f2j-f7g9-g3gf, Server Action redirect chain credential disclosure (High) | A Server Action redirecting to a local route that redirects off-site | None: the portal defines no app Server Actions that redirect; mutations are Route Handlers (ADR 0002). Payload admin uses its own server functions without such redirects. |
| GHSA-rq6j-fh97-5944, unsafe `distDir` (High) | A custom distDir overlapping a static root | None: default `.next`. |
| GHSA-88fg-wmqf-r2vf, HEAD on streaming GET Route Handler (High) | A streaming GET handler | None: the portal has no streaming GET handlers. |
| GHSA-8887-pcm3-cj28 / GHSA-7v27-pfr2-q832, image optimiser DoS (High) | `next/image` optimisation of attacker bytes | Mitigated: `images.unoptimized = true` and no `next/image`. |
| GHSA-v7pf-f7p7-pj9g, cross-origin Link prefetch XSS (Medium) | Attacker-influenced `Link` targets | Rule `href`s are restricted to internal paths by the rule schema (`actionSchema`). |
| GHSA-v3w4-h9c5-whmh, proxy duplicate-query bypass (Medium) | Authorisation in proxy | None: no proxy. |
| GHSA-ccxq-p9j9-rxm5, Turbopack font fetch (Medium) | Remote font fetch at build | None: no `next/font` remote fonts. |

## Decision
Do not diverge from the website's pinned version unilaterally (the brief says to keep the same stack versions). Apply the mitigations above. If the npm audit gate flags `next`, the advisories go into `scripts/audit-check.mjs` with this ADR as the reason and a short expiry. **Escalate:** upgrade both the website and the portal to 16.5.2 together (Requires Mark).
