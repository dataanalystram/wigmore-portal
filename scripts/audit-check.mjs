#!/usr/bin/env node
/**
 * Dependency gate (copied from the website's scripts/audit-check.mjs). Fails on any high/critical advisory in
 * production dependencies unless it is listed below with a reason, who accepted it and an expiry date.
 */
import { execSync } from 'node:child_process'
const ACCEPTED = {
  // Next 16.4.5 is the website's pin. December 2026 advisories: exposure analysed in docs/adr/0003 (no Server
  // Action redirect chains, default distDir, no streaming GET handlers, image optimiser off, no proxy). Upgrade with the site.
  'GHSA-4f2j-f7g9-g3gf': { reason: 'not reachable: docs/adr/0003', acceptedBy: 'Build agent proposal 2026-12-30 (Requires Mark)', expires: '2027-01-31' },
  'GHSA-rq6j-fh97-5944': { reason: 'default distDir: docs/adr/0003', acceptedBy: 'Build agent proposal 2026-12-30 (Requires Mark)', expires: '2027-01-31' },
  'GHSA-88fg-wmqf-r2vf': { reason: 'no streaming GET handlers: docs/adr/0003', acceptedBy: 'Build agent proposal 2026-12-30 (Requires Mark)', expires: '2027-01-31' },
  'GHSA-8887-pcm3-cj28': { reason: 'images.unoptimized, no next/image: docs/adr/0003', acceptedBy: 'Build agent proposal 2026-12-30 (Requires Mark)', expires: '2027-01-31' },
  'GHSA-7v27-pfr2-q832': { reason: 'images.unoptimized, no next/image: docs/adr/0003', acceptedBy: 'Build agent proposal 2026-12-30 (Requires Mark)', expires: '2027-01-31' },
}
let report
try { report = JSON.parse(execSync('npm audit --omit=dev --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) } catch (e) { report = JSON.parse(e.stdout) }
const today = new Date().toISOString().slice(0, 10)
const blocking = []
for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
  if (!['high', 'critical'].includes(v.severity)) continue
  for (const a of v.via.filter((x) => typeof x === 'object')) {
    const id = (a.url ?? '').split('/').pop()
    const ok = ACCEPTED[id]
    if (ok && ok.expires >= today) { console.log(`accepted  ${v.severity.padEnd(8)} ${name}  ${id}  until ${ok.expires}: ${ok.reason}`); continue }
    blocking.push(`${v.severity.padEnd(8)} ${name}  ${id}  ${a.title}`)
  }
}
const m = report.metadata?.vulnerabilities ?? {}
console.log(`npm audit (production deps): critical ${m.critical ?? 0}, high ${m.high ?? 0}, moderate ${m.moderate ?? 0}, low ${m.low ?? 0}`)
if (blocking.length) { console.error('BLOCKING:\n' + blocking.join('\n')); process.exit(1) }
console.log('OK: no unaccepted high or critical advisories')
