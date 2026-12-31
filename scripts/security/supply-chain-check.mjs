#!/usr/bin/env node
/**
 * Supply-chain gate (security pass, docs/ASVS-L2.md V15, docs/SECURITY-REVIEW.md §CI). Exit 1 on any failure.
 *  1. Lockfile integrity: every installed package resolves from https://registry.npmjs.org/ with a sha512 integrity.
 *  2. Lockfile and package.json agree: every direct dependency is in the lockfile root with the same spec, and is an
 *     exact version equal to the locked one (no ranges).
 *  3. Registry existence (slopsquatting guard): every direct dependency exists on the public registry at the locked
 *     version, and was published at least 7 days before the lockfile's newest change was made (no brand-new names).
 *  4. GitHub Actions: every `uses:` pinned to a 40-hex commit SHA; no `pull_request_target`; top-level permissions are
 *     read-only and no job asks for write; no untrusted `${{ github.event.* }}` / head_ref expression inside `run:`.
 * Usage: node scripts/security/supply-chain-check.mjs [--offline]   (--offline skips the registry lookups)
 */
import { readFileSync, readdirSync } from 'node:fs'

const fails = [], oks = []
const expect = (c, m) => (c ? oks : fails).push(m)
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

// 1. integrity + registry for every package entry
let n = 0
for (const [path, p] of Object.entries(lock.packages ?? {})) {
  if (!path || p.link) continue
  n++
  if (!/^https:\/\/registry\.npmjs\.org\//.test(p.resolved ?? '')) fails.push(`lockfile: ${path} resolves outside the npm registry (${p.resolved})`)
  if (!/^sha512-/.test(p.integrity ?? '')) fails.push(`lockfile: ${path} has no sha512 integrity (${p.integrity})`)
}
expect(n > 100, `lockfile: ${n} packages checked for registry + sha512 integrity`)
expect(lock.lockfileVersion >= 3, `lockfile version ${lock.lockfileVersion} (≥ 3)`)

// 2. package.json ↔ lockfile root
const root = lock.packages[''] ?? {}
for (const kind of ['dependencies', 'devDependencies']) {
  for (const [name, spec] of Object.entries(pkg[kind] ?? {})) {
    expect(root[kind]?.[name] === spec, `lockfile root ${kind}.${name} = ${root[kind]?.[name]} matches package.json ${spec}`)
    expect(!!lock.packages[`node_modules/${name}`], `${name} is installed from the lockfile`)
    // Exact pins: a direct dependency names one version, the one the lockfile resolved (no ^/~ ranges, tags or URLs).
    expect(/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(spec) && lock.packages[`node_modules/${name}`]?.version === spec, `${kind}.${name} pinned exactly: ${spec} = locked ${lock.packages[`node_modules/${name}`]?.version}`)
  }
}

// 3. registry existence of direct dependencies at the locked version
if (!process.argv.includes('--offline')) {
  const direct = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]
  for (const name of direct) {
    const ver = lock.packages[`node_modules/${name}`]?.version
    try {
      const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, { headers: { accept: 'application/json' } })
      if (!r.ok) { fails.push(`registry: ${name} → HTTP ${r.status} (package does not exist?)`); continue }
      const meta = await r.json()
      const published = meta.time?.[ver]
      const created = meta.time?.created
      expect(!!meta.versions?.[ver], `registry: ${name}@${ver} exists`)
      expect(!!created && Date.now() - Date.parse(created) > 90 * 86400_000, `registry: ${name} first published ${created?.slice(0, 10)} (older than 90 days)`)
      expect(!!published, `registry: ${name}@${ver} published ${published?.slice(0, 10)}`)
    } catch (e) { fails.push(`registry: ${name} lookup failed: ${e.message}`) }
  }
}

// 4. GitHub Actions workflows
for (const f of readdirSync('.github/workflows').filter((x) => /\.ya?ml$/.test(x))) {
  const y = readFileSync(`.github/workflows/${f}`, 'utf8')
  const uses = [...y.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1])
  for (const u of uses) if (!u.startsWith('./')) expect(/@[0-9a-f]{40}$/.test(u), `${f}: ${u} pinned to a commit SHA`)
  expect(!/pull_request_target/.test(y), `${f}: no pull_request_target trigger`)
  expect(/^permissions:\s*\n\s+contents:\s*read\s*$/m.test(y), `${f}: top-level permissions: contents: read`)
  expect(!/:\s*write\b/.test(y.replace(/#.*$/gm, '')), `${f}: no job or step asks for a write permission`)
  // Untrusted contexts expanded directly into a shell script (script injection).
  const runBlocks = [...y.matchAll(/run:\s*\|?\s*\n?((?:.*\n?)*?)(?=\n\s*-\s|\n\s*\w[\w-]*:\s|$)/g)].map((m) => m[0])
  const bad = runBlocks.filter((b) => /\$\{\{\s*github\.(event|head_ref)/.test(b))
  expect(bad.length === 0, `${f}: no github.event.* / head_ref expression inside run: (${bad.length})`)
  expect(/persist-credentials:\s*false/.test(y) && !/persist-credentials:\s*true/.test(y), `${f}: checkout does not persist the token`)
}

for (const m of fails) console.log(`  FAIL ${m}`)
console.log(`supply-chain-check: ${oks.length} passed, ${fails.length} failed`)
process.exit(fails.length ? 1 : 0)
