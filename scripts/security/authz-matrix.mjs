/**
 * Authorisation matrix over the wire (security hardening pass, docs/SECURITY.md §4, docs/ASVS-L2.md V4/V8/V13).
 * Against a running dev-persona build with a FRESH seed. Plain HTTP, no browser. Exit 1 on any failed check.
 *
 *  A. Transport and CSRF for EVERY mutating endpoint: no Origin, foreign Origin and Origin "null" → 403; wrong content
 *     type → 415 (handler routes); signed out → 401 (non-public); oversize body → 413; malformed JSON → 400; unknown
 *     field → 422 (strict schemas: no mass assignment).
 *  B. Cross-organisation IDOR for EVERY endpoint that takes an id, for EVERY persona: an id from an organisation the
 *     persona cannot see, a random UUID and a non-UUID must answer the SAME status and body (no existence oracle), never
 *     2xx, and the foreign row must be unchanged in the database.
 *  C. Role gates: rule console, simulation and the reminder sweep, for every persona.
 *  D. Pages × personas: signed out → sign-in redirect; internal pages only for their roles; another organisation's
 *     journey, discovery and proposal pages → not found.
 * Needs: BASE (default http://localhost:3000), DATABASE_URI (owner; only to look up seeded ids and verify no change).
 */
import pg from 'pg'
import { randomUUID } from 'node:crypto'
import { writeFileSync, mkdirSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const db = new pg.Pool({ connectionString: process.env.DATABASE_URI })
const PERSONAS = ['priya', 'sam', 'mara', 'theo', 'alex', 'cora', 'pat', 'avery', 'ezra']
const ROLE = { priya: 'prospect', sam: 'customer', mara: 'customer', theo: 'customer', alex: 'gainsight_ae', cora: 'consultant', pat: 'partner', avery: 'approver', ezra: 'experience_admin' }
const results = []
const check = (ok, area, msg) => { results.push({ ok: !!ok, area, msg }); if (!ok) console.log(`  FAIL [${area}] ${msg}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function req(path, { method = 'GET', cookie, origin = BASE, ctype = 'application/json', body, raw } = {}) {
  const headers = {}
  if (origin) headers.origin = origin
  if (ctype) headers['content-type'] = ctype
  if (cookie) headers.cookie = cookie
  const r = await fetch(`${BASE}${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' })
  return { status: r.status, text: await r.text(), headers: r.headers }
}
async function signIn(persona) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${BASE}/auth/dev`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ persona }), redirect: 'manual' })
    if (r.status === 429) { await sleep(61_000); continue }
    const set = r.headers.getSetCookie?.() ?? []
    const c = set.find((x) => /^(__Host-)?wp_session=/.test(x))
    if (!r.ok || !c) throw new Error(`sign-in ${persona}: ${r.status}`)
    // Session cookie flags (ASVS V3.3/V3.4): httpOnly, SameSite=Lax, Path=/; Secure + __Host- prefix on https origins.
    check(/;\s*httponly/i.test(c) && /;\s*samesite=lax/i.test(c) && /;\s*path=\//i.test(c), 'session', `${persona}: session cookie httpOnly, SameSite=Lax, Path=/ (${c.replace(/=[^;]+/, '=…')})`)
    check(BASE.startsWith('https://') ? /^__Host-/.test(c) && /;\s*secure/i.test(c) : !/;\s*domain=/i.test(c), 'session', `${persona}: no Domain attribute; Secure and __Host- on https`)
    return c.split(';')[0]
  }
  throw new Error(`sign-in ${persona}: rate limited three times`)
}

// ---------- ids from the seed: what each persona can see
const principals = Object.fromEntries((await db.query(`SELECT id, subject FROM portal.principals WHERE subject LIKE 'dev:%'`)).rows.map((r) => [r.subject.slice(4), r.id]))
async function visible(persona) {
  const pid = principals[persona]
  const orgs = (await db.query(`SELECT DISTINCT org_id FROM portal.memberships WHERE principal_id = $1 AND (expires_at IS NULL OR expires_at > now())`, [pid])).rows.map((r) => r.org_id)
  const grants = (await db.query(`SELECT journey_id FROM portal.journey_grants WHERE principal_id = $1`, [pid])).rows.map((r) => r.journey_id)
  return { pid, orgs, grants }
}
async function foreignRow(table, v, extra = '', params = []) {
  const r = await db.query(`SELECT t.id FROM portal.${table} t WHERE NOT (t.org_id = ANY($1::uuid[])) AND NOT (${table === 'journeys' ? 't.id' : 't.journey_id'} = ANY($2::uuid[])) ${extra} ORDER BY t.id LIMIT 1`, [v.orgs, v.grants, ...params])
  return r.rows[0]?.id ?? null
}
const snapshot = async (table, id) => JSON.stringify((await db.query(`SELECT * FROM portal.${table} WHERE id = $1`, [id])).rows[0] ?? null)

// ---------- A. transport and CSRF on every mutating endpoint
const U = randomUUID()
const MUTATING = [
  // [path, valid body, public?]
  ['/portal-api/actions/' + U, { move: 'respond' }],
  ['/portal-api/classify', { text: 'improve our customer education' }, true],
  ['/portal-api/engagements', { kind: 'clicked', correlationId: U, ruleId: 'r1' }],
  ['/portal-api/journeys', { objectiveKey: 'improve-education' }],
  ['/portal-api/journeys/' + U + '/answers', { qid: 'lms_status', state: 'unknown' }],
  ['/portal-api/journeys/' + U + '/complete', {}],
  ['/portal-api/journeys/' + U + '/help', {}],
  ['/portal-api/journeys/' + U + '/proposal', {}],
  ['/portal-api/milestones/' + U, { status: 'in_progress' }],
  ['/portal-api/notices/' + U, {}],
  ['/portal-api/outcomes/' + U, { actual: 1, evidence: 'abc' }],
  ['/portal-api/outcomes/' + U + '/verification', { action: 'submit_evidence', reference: 'ref-1' }],
  ['/portal-api/preferences', { serviceEmail: true }],
  ['/portal-api/proposals/' + U, { action: 'withdraw' }],
  ['/portal-api/reminders', {}],
  ['/portal-api/rules/not-a-rule', { action: 'disable' }],
  ['/portal-api/rules/simulate', { trigger: 'portal_visit', ctx: {}, answers: {}, includeDrafts: false }],
  ['/portal-api/track', { event: 'page_view', assetKey: 'objective_x' }],
]
console.log(`Authz matrix against ${BASE}`)
const sam = await signIn('sam')
for (const [path, body, isPublic] of MUTATING) {
  const p = path.replace(U, '<uuid>')
  for (const [label, origin] of [['no Origin', null], ['foreign Origin', 'https://evil.example'], ['Origin null', 'null']]) {
    const r = await req(path, { method: 'POST', cookie: sam, origin, body })
    check(r.status === 403, 'csrf', `${p}: ${label} → ${r.status} (want 403)`)
  }
  const ct = await req(path, { method: 'POST', cookie: sam, ctype: 'text/plain', raw: JSON.stringify(body) })
  check(ct.status === 415, 'csrf', `${p}: text/plain body → ${ct.status} (want 415; a form post cannot reach the handler)`)
  if (!isPublic) { const an = await req(path, { method: 'POST', body }); check(an.status === 401, 'authn', `${p}: signed out → ${an.status} (want 401)`) }
  const big = await req(path, { method: 'POST', cookie: sam, raw: JSON.stringify({ ...body, pad: 'x'.repeat(17 * 1024) }) })
  check(big.status === 413, 'input', `${p}: 17 KB body → ${big.status} (want 413)`)
  const bad = await req(path, { method: 'POST', cookie: sam, raw: '{"oops":' })
  check(bad.status === 400, 'input', `${p}: malformed JSON → ${bad.status} (want 400)`)
  const extra = await req(path, { method: 'POST', cookie: sam, body: { ...body, isAdmin: true } })
  check(extra.status === 422, 'input', `${p}: unknown field → ${extra.status} (want 422, strict schema)`)
}
// Sign-in, sign-out and the demo tracker are outside the handler but must refuse cross-origin posts too.
for (const path of ['/auth/dev', '/auth/sign-out', '/demo/website/track']) {
  for (const origin of [null, 'https://evil.example']) {
    const r = await req(path, { method: 'POST', origin, body: { persona: 'sam' } })
    check(r.status === 403, 'csrf', `${path}: ${origin ?? 'no'} Origin → ${r.status} (want 403)`)
  }
}

// ---------- B. cross-organisation IDOR, every id endpoint × every persona
const ID_ENDPOINTS = [
  { table: 'assigned_actions', path: (id) => `/portal-api/actions/${id}`, body: { move: 'respond' } },
  { table: 'journeys', path: (id) => `/portal-api/journeys/${id}/answers`, body: { qid: 'lms_status', state: 'unknown' } },
  { table: 'journeys', path: (id) => `/portal-api/journeys/${id}/complete`, body: {} },
  { table: 'journeys', path: (id) => `/portal-api/journeys/${id}/help`, body: {} },
  { table: 'journeys', path: (id) => `/portal-api/journeys/${id}/proposal`, body: {} },
  { table: 'milestones', path: (id) => `/portal-api/milestones/${id}`, body: { status: 'done' } },
  { table: 'outcomes', path: (id) => `/portal-api/outcomes/${id}`, body: { actual: 999, evidence: 'idor probe' } },
  { table: 'outcomes', path: (id) => `/portal-api/outcomes/${id}/verification`, body: { action: 'submit_evidence', reference: 'idor-probe' } },
  { table: 'proposals', path: (id) => `/portal-api/proposals/${id}`, body: { action: 'withdraw' } },
  { table: 'engagements', path: (id) => `/portal-api/notices/${id}`, body: {}, notices: true },
]
// Probe fixture: one fictional organisation with NO memberships or grants (so no persona can see it), holding one row of
// every id-addressed table, copied from a seeded row with ids, organisation, journey, assignee/recipient and dedupe keys
// replaced. The seed alone has no foreign row for some personas (an approver or a multi-org customer can see every
// seeded organisation that holds outcomes/proposals; notices belong to their recipient), and an absent row is a FAILED
// check, never a skip. Removed again at the end.
const FIX = {}
async function cloneRow(table, overrides) {
  const src = (await db.query(`SELECT id FROM portal.${table} ORDER BY id LIMIT 1`)).rows[0]?.id
  if (!src) return null
  const r = await db.query(`INSERT INTO portal.${table} SELECT (jsonb_populate_record(NULL::portal.${table}, to_jsonb(s) || $1::jsonb)).* FROM portal.${table} s WHERE s.id = $2 RETURNING id`, [JSON.stringify({ id: randomUUID(), ...overrides }), src])
  return r.rows[0].id
}
try {
  FIX.principal = (await db.query(`INSERT INTO portal.principals (subject, display_name, email, kind, roles) VALUES ($1, 'Probe Nobody (fictional)', 'probe.nobody@example.test', 'external', '{customer}') RETURNING id`, [`probe:${randomUUID()}`])).rows[0].id
  FIX.org = (await db.query(`INSERT INTO portal.organizations (name, kind, is_demo) VALUES ('Fabrikam Probe Ltd (fictional)', 'customer', true) RETURNING id`)).rows[0].id
  FIX.journeys = await cloneRow('journeys', { org_id: FIX.org, created_by: FIX.principal })
  const inJ = { org_id: FIX.org, journey_id: FIX.journeys }
  FIX.milestones = await cloneRow('milestones', inJ)
  FIX.outcomes = await cloneRow('outcomes', inJ)
  FIX.proposals = await cloneRow('proposals', { ...inJ, created_by: FIX.principal })
  FIX.assigned_actions = await cloneRow('assigned_actions', { ...inJ, assignee: FIX.principal, created_by: FIX.principal, subject_id: FIX.journeys, dedupe_key: `probe:${randomUUID()}` })
  FIX.engagements = await cloneRow('engagements', { ...inJ, recipient: FIX.principal, channel: 'in_app', dedupe_key: `probe:${randomUUID()}` })
} catch (e) { check(false, 'idor', `probe fixture could not be created: ${e.message}`) }
const fixtureTables = ['journeys', 'milestones', 'outcomes', 'proposals', 'assigned_actions', 'engagements']
check(fixtureTables.every((t) => FIX[t]), 'idor', `probe fixture: one foreign row in ${fixtureTables.map((t) => `${t}=${FIX[t] ? 'ok' : 'MISSING'}`).join(' ')}`)

const cookies = { sam }
for (const persona of PERSONAS) {
  cookies[persona] ??= await signIn(persona)
  const v = await visible(persona)
  for (const e of ID_ENDPOINTS) {
    const seeded = e.notices ? (await db.query(`SELECT id FROM portal.engagements WHERE recipient <> $1 AND channel = 'in_app' AND NOT (id = ANY($2::uuid[])) ORDER BY id LIMIT 1`, [v.pid, [FIX.engagements ?? randomUUID()]])).rows[0]?.id
      : await foreignRow(e.table, v, `AND NOT (t.id = ANY($3::uuid[]))`, [[FIX[e.table] ?? randomUUID()]])
    const probes = [['seeded', seeded], ['fixture', FIX[e.table]]].filter(([, id]) => id)
    const label0 = `${persona} ${e.path('<id>')}`
    if (!FIX[e.table]) { check(false, 'idor', `${label0}: no foreign ${e.table} row to probe (fixture missing)`); continue }
    for (const [src, fid] of probes) {
      const label = `${label0} [${src}]`
      const before = await snapshot(e.table, fid)
      const [f, rnd, junk] = [await req(e.path(fid), { method: 'POST', cookie: cookies[persona], body: e.body }), await req(e.path(randomUUID()), { method: 'POST', cookie: cookies[persona], body: e.body }), await req(e.path('not-a-uuid'), { method: 'POST', cookie: cookies[persona], body: e.body })]
      check(f.status >= 400 && f.status !== 422, 'idor', `${label}: foreign id → ${f.status} (never 2xx)`)
      check(f.status === rnd.status && f.text === rnd.text, 'idor', `${label}: foreign id and random id answer the same (${f.status} ${f.text.slice(0, 60)} | ${rnd.status} ${rnd.text.slice(0, 60)})`)
      check(junk.status === rnd.status, 'idor', `${label}: non-UUID id → ${junk.status} like a random id (${rnd.status}), not a 500`)
      check((await snapshot(e.table, fid)) === before, 'idor', `${label}: foreign ${e.table} row unchanged`)
    }
  }
}

// ---------- C. role gates
for (const persona of PERSONAS) {
  const c = cookies[persona], admin = ROLE[persona] === 'experience_admin'
  const sim = await req('/portal-api/rules/simulate', { method: 'POST', cookie: c, body: { trigger: 'portal_visit', ctx: {}, answers: {}, includeDrafts: false } })
  check(admin ? sim.status === 200 : sim.status === 403, 'role', `${persona}: rule simulation → ${sim.status} (want ${admin ? 200 : 403})`)
  const rule = await req('/portal-api/rules/not-a-rule', { method: 'POST', cookie: c, body: { action: 'disable' } })
  check(admin ? rule.status === 404 : rule.status === 403, 'role', `${persona}: rule change → ${rule.status} (want ${admin ? '404 for an unknown rule' : 403})`)
  if (ROLE[persona] !== 'consultant') { const rem = await req('/portal-api/reminders', { method: 'POST', cookie: c, body: {} }); check(rem.status === 403, 'role', `${persona}: reminder sweep → ${rem.status} (want 403)`) }
  // Payload REST: portal personas have no Payload session; users and rules are not readable or creatable.
  for (const [m, p, b] of [['GET', '/api/users'], ['POST', '/api/users', { email: 'x@example.test', password: 'Passw0rd-not-real', roles: ['experience_admin'] }], ['GET', '/api/personalization-rules?draft=true']]) {
    const r = await req(p, { method: m, cookie: c, body: b })
    check(r.status === 401 || r.status === 403, 'payload', `${persona}: ${m} ${p} → ${r.status} (want 401/403)`)
  }
}
const reg = await req('/api/users/first-register', { method: 'POST', body: { email: 'intruder@example.test', password: 'Passw0rd-not-real' } })
check(reg.status >= 400 && reg.status < 500 && !/"token"/.test(reg.text), 'payload', `anonymous POST /api/users/first-register → ${reg.status} (no account, no token)`)
const intruder = (await db.query(`SELECT count(*)::int AS n FROM public.users WHERE email = 'intruder@example.test'`).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n
check(intruder === 0, 'payload', `no user created by the anonymous registration attempt (${intruder})`)

// ---------- D. pages × personas
const outcome = (r) => {
  const loc = r.headers.get('location'); const m = /NEXT_REDIRECT;(?:replace|push);([^;"]+);30[378]/.exec(r.text)
  if (r.status >= 300 && r.status < 400 && loc) return `redirect:${new URL(loc, BASE).pathname}`
  if (m) return `redirect:${m[1].split('?')[0]}`
  if (r.status === 404 || /NEXT_HTTP_ERROR_FALLBACK;404/.test(r.text) || /data-testid="not-available"/.test(r.text)) return 'notfound'
  if (r.status === 200) return 'ok'
  return `status:${r.status}`
}
const allow = (roles) => (p) => (roles.includes(ROLE[p]) ? 'ok' : 'redirect:/workspace')
const PAGES = [
  ['/workspace', (p) => (ROLE[p] === 'experience_admin' ? 'redirect:/internal/rules' : 'ok')],
  ['/workspace/actions', (p) => (ROLE[p] === 'experience_admin' ? 'redirect:/internal/rules' : 'ok')],
  ['/workspace/account', () => 'ok'], ['/workspace/messages', () => 'ok'],
  ['/internal', allow(['consultant', 'gainsight_ae', 'approver'])],
  ['/internal/approvals', allow(['approver'])],
  ['/internal/evidence', allow(['consultant', 'approver', 'gainsight_ae', 'experience_admin'])],
  ['/internal/rules', allow(['experience_admin'])],
]
for (const [path] of [...PAGES, ['/workspace/chat']]) {
  const o = outcome(await req(path, { ctype: null, origin: null }))
  check(o === 'redirect:/sign-in', 'pages', `signed out ${path} → ${o} (want redirect:/sign-in)`)
}
for (const persona of PERSONAS) {
  for (const [path, want] of PAGES) {
    const o = outcome(await req(path, { cookie: cookies[persona], ctype: null, origin: null }))
    check(o === want(persona), 'pages', `${persona} ${path} → ${o} (want ${want(persona)})`)
  }
  const v = await visible(persona)
  const fj = await foreignRow('journeys', v), fp = await foreignRow('proposals', v)
  for (const path of [`/workspace/journeys/${fj}`, `/workspace/journeys/${fj}/discover`, `/internal/proposals/${fp}`]) {
    const o = outcome(await req(path, { cookie: cookies[persona], ctype: null, origin: null }))
    check(o === 'notfound', 'pages', `${persona} ${path.replace(/[0-9a-f-]{36}/, '<foreign>')} → ${o} (want notfound)`)
  }
}

const failed = results.filter((r) => !r.ok)
const byArea = {}
for (const r of results) { byArea[r.area] ??= { pass: 0, fail: 0 }; byArea[r.area][r.ok ? 'pass' : 'fail']++ }
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/authz-matrix.json', JSON.stringify({ at: new Date().toISOString(), base: BASE, byArea, results }, null, 2))
console.log(`Authz matrix: ${results.length - failed.length} passed, ${failed.length} failed (${Object.entries(byArea).map(([k, x]) => `${k} ${x.pass}/${x.pass + x.fail}`).join(', ')})`)
// Remove the probe fixture (journey cascade takes milestones, outcomes, proposals, actions, engagements).
try {
  if (FIX.journeys) await db.query('DELETE FROM portal.journeys WHERE id = $1', [FIX.journeys])
  if (FIX.org) await db.query('DELETE FROM portal.organizations WHERE id = $1', [FIX.org])
  if (FIX.principal) await db.query('DELETE FROM portal.principals WHERE id = $1', [FIX.principal])
} catch (e) { console.log(`  note: probe fixture cleanup: ${e.message} (fresh seed follows in CI)`) }
await db.end()
process.exit(failed.length ? 1 : 0)
