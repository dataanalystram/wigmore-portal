# ADR 0001: API body validation without a direct zod dependency

Status: Accepted (30 Dec 2026). Supersedes ADR-005 in docs/DECISIONS.md.

## Context
The Experience API (`/portal-api/*`) needs strict parsing of JSON bodies, so unknown keys can't be mass-assigned and types and lengths are bounded. Personalisation rules stored in Payload also need shape validation (conditions, actions).

What we checked in the website (`dataanalystram/wigmorerealcodewebsite` at 7247d7d, read-only):
- `package.json` has **no direct zod dependency**.
- `package-lock.json` has a single `node_modules/zod` at **3.25.76**. It is pulled in by `@payloadcms/plugin-mcp` (`"zod": "^3.25.50"`).
- The site's own code imports zod only in `src/mcp/tools.ts` and `src/mcp/toolset.ts` (MCP tool schemas), using the transitive copy.
- The site's `scripts/audit-check.mjs` accepted **GHSA-mrhx-c7xc-m3w5** (zod, High) only until **2026-12-12**. That exception has expired.

Advisory, checked on 30 Dec 2026 at https://github.com/advisories/GHSA-mrhx-c7xc-m3w5 (CVE-2023-54404, CVSS 8.2): zod `< 4.6.6` can exhaust memory when an array schema validates a large array. Issues accumulate for every failing element. The fix is only in 4.6.6, with no 3.x release.

## Options
1. Add zod 3.25.76 directly (the version plugin-mcp pulls in). This matches the site's transitive version. However, the portal does not use plugin-mcp, so this adds a direct dependency with a live High advisory, and the npm audit gate would fail without a new exception.
2. Add zod 4.6.6 (patched). This diverges from the site's pinned major version, which conflicts with "don't upgrade without reason / align with the site".
3. **Follow the site's own approach.** Payload field `validate` covers admin input. A small strict validator covers the API boundary (`src/lib/validate.ts`, about 90 lines). It:
   - rejects unknown keys;
   - checks an array's **length before visiting any element** and stops at the first error, so oversized input costs O(1);
   - caps every body at 16 KB **before** `JSON.parse`.

## Decision
Option 3. zod is removed from `package.json` and the lockfile. There are no zod packages in `package-lock.json`.

## Consequences
- We maintain about 90 lines of validator code, covered by unit tests in `scripts/unit-test.ts`.
- If the portal later adopts plugin-mcp or zod 4, revisit together with the website (Requires Mark).
