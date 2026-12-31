/**
 * Contract tests for the integration boundaries (M10, requirement 10): Keycloak (identity), Axiom decisioning,
 * Neo4j (ontology evaluation) and LangGraph (workflow execution). Each contract runs against the portal's local adapter
 * where one exists AND against an in-memory fake standing in for the future real system, so a real adapter can be
 * dropped in and must pass the same suite. No network, no database. Run: npx tsx --test scripts/contract-test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose'
import { decide, type Decision, type DecisionInput, type Rule } from '../src/engine/decision'
import { guardDecision, localDecisioning, localPorts } from '../src/integration/local'
import type { AuthorisedContext, DecisioningService, IdentityProvider, OntologyEvaluator, WorkflowExecutor, WorkflowRun, WorkflowStatusReader } from '../src/integration/ports'
import { __setJwks, identityFromTokens } from '../src/auth/keycloak'
import { PATHWAYS, OBJECTIVES } from '../src/seed/config-data'
import type { Pathway } from '../src/engine/recommend'

const rule = (o: Partial<Rule> = {}): Rule => ({ ruleId: 'r1', name: 'R1', version: 3, status: 'published', trigger: 'portal_visit', priority: 10, action: { type: 'show_next_action', label: 'Go', href: '/x' }, channel: 'portal', ...o })
const input = (o: Partial<DecisionInput> = {}): DecisionInput => ({ trigger: 'portal_visit', authorized: true, ctx: { roles: ['customer'] }, rules: [rule()], ...o })

// ------------------------------------------------------------------ Axiom decisioning
/** Fake remote engine: answers like a real service would, including one deliberately hostile answer. */
const fakeAxiom = (mode: 'honest' | 'hostile-action' | 'unknown-rule'): DecisioningService => ({
  decide: async (i) => {
    if (!i.authorized) return { source: 'axiom', decision: null }
    const d = decide(i)
    if (!d) return { source: 'axiom', decision: null }
    const forged: Decision = mode === 'hostile-action' ? { ...d, action: { type: 'grant_access' as never } }
      : mode === 'unknown-rule' ? { ...d, rule: { ruleId: 'not-supplied', version: 1 } } : d
    return { source: 'axiom', decision: guardDecision(i, forged) }
  },
})
const decisioningContract = (name: string, svc: DecisioningService) => {
  test(`decisioning contract [${name}]: unauthorised context gets no decision`, async () => {
    assert.equal((await svc.decide(input({ authorized: false }))).decision, null)
  })
  test(`decisioning contract [${name}]: selects only among supplied rules and allowed actions, deterministically`, async () => {
    const i = input({ rules: [rule(), rule({ ruleId: 'r2', priority: 20 })] })
    const a = (await svc.decide(i)).decision, b = (await svc.decide(i)).decision
    assert.deepEqual(a, b)
    assert.ok(a && (a.rule === null || ['r1', 'r2'].includes(a.rule.ruleId)))
    assert.ok(['show_next_action', 'show_content', 'load_question_set', 'notify_reviewer', 'show_corrective_action', 'show_evidence', 'send_email', 'show_engagement'].includes(a!.action.type))
  })
  test(`decisioning contract [${name}]: names its source`, async () => {
    assert.ok(['seeded-deterministic', 'axiom'].includes((await svc.decide(input())).source))
  })
}
decisioningContract('local engine', localDecisioning)
decisioningContract('fake Axiom (honest)', fakeAxiom('honest'))
decisioningContract('fake Axiom (returns a forbidden action)', fakeAxiom('hostile-action'))
decisioningContract('fake Axiom (returns a rule the portal never supplied)', fakeAxiom('unknown-rule'))
test('decisioning guard: a forbidden action or unknown rule from an adapter becomes the neutral default', async () => {
  assert.equal((await fakeAxiom('hostile-action').decide(input())).decision?.outcome, 'default')
  assert.equal((await fakeAxiom('unknown-rule').decide(input())).decision?.rule, null)
  assert.equal((await fakeAxiom('honest').decide(input())).decision?.rule?.ruleId, 'r1')
})

// ------------------------------------------------------------------ Neo4j (ontology evaluation)
const ctx = (o: Partial<AuthorisedContext> = {}): AuthorisedContext => ({ orgId: '00000000-0000-4000-8000-000000000001', orgKind: 'customer', journeyId: '00000000-0000-4000-8000-000000000002', objectiveKey: 'improve-education', answers: { lms_status: { state: 'unknown', value: null }, audiences: { state: 'answered', value: ['customers'] } }, ...o })
/** Fake graph: objective -[:REALISED_BY]-> capability, held in memory (what a Neo4j adapter would query). */
const fakeNeo4j = (pathways: Pathway[]): OntologyEvaluator => {
  const edges = pathways.flatMap((p) => p.objectiveKeys.map((o) => [o, p.key] as const))
  return { evaluate: async (c) => ({ source: 'axiom', capabilities: edges.filter(([o]) => o === c.objectiveKey).map(([, k]) => k).sort(), gaps: Object.entries(c.answers).filter(([, a]) => a.state === 'unknown').map(([k]) => k).sort() }) }
}
const ontologyContract = (name: string, svc: OntologyEvaluator, pathways: Pathway[]) => {
  test(`ontology contract [${name}]: capabilities are pathways for the objective only; gaps are exactly the unknown answers`, async () => {
    const r = await svc.evaluate(ctx())
    const allowed = new Set(pathways.filter((p) => p.objectiveKeys.includes('improve-education')).map((p) => p.key))
    assert.ok(r.capabilities.length > 0 && r.capabilities.every((c) => allowed.has(c)))
    assert.deepEqual([...r.gaps].sort(), ['lms_status'])
  })
  test(`ontology contract [${name}]: an objective with no pathways yields no capabilities (no invented knowledge)`, async () => {
    assert.deepEqual((await svc.evaluate(ctx({ objectiveKey: 'no-such-objective' }))).capabilities, [])
  })
}
const pw = PATHWAYS as unknown as Pathway[]
ontologyContract('local seeded adapter', localPorts({ objectives: OBJECTIVES as never, pathways: pw }).ontology, pw)
ontologyContract('fake Neo4j graph', fakeNeo4j(pw), pw)

// ------------------------------------------------------------------ LangGraph (workflow execution)
/** Fake LangGraph runtime: in-memory runs keyed by idempotency key; `failFirst` makes the first attempt fail. */
const fakeLangGraph = (failFirst = false): WorkflowExecutor & WorkflowStatusReader => {
  const runs = new Map<string, WorkflowRun>()
  let n = 0
  return {
    execute: async (_c, _wf, key) => {
      const r = runs.get(key)
      if (r && r.status !== 'failed') return { ...r, duplicate: true }
      const attempts = (r?.attempts ?? 0) + 1
      const status = failFirst && attempts === 1 ? 'failed' : 'succeeded'
      const run: WorkflowRun = { runId: r?.runId ?? `run-${++n}`, status, attempts, duplicate: false }
      runs.set(key, run)
      return run
    },
    status: async (key) => runs.get(key) ?? null,
  }
}
const workflowContract = (name: string, make: (failFirst: boolean) => WorkflowExecutor & WorkflowStatusReader) => {
  test(`workflow contract [${name}]: the same idempotency key runs once; a repeat is a duplicate of the same run`, async () => {
    const x = make(false)
    const a = await x.execute(ctx(), 'wf:edu', 'roadmap:j:r'), b = await x.execute(ctx(), 'wf:edu', 'roadmap:j:r')
    assert.equal(a.status, 'succeeded'); assert.equal(a.duplicate, false); assert.equal(b.duplicate, true); assert.equal(b.runId, a.runId)
    assert.equal((await x.status('roadmap:j:r'))?.status, 'succeeded')
  })
  test(`workflow contract [${name}]: a failed run is retried in place (same run id, attempts + 1), never a second run`, async () => {
    const x = make(true)
    const a = await x.execute(ctx(), 'wf:edu', 'k'), b = await x.execute(ctx(), 'wf:edu', 'k')
    assert.equal(a.status, 'failed'); assert.equal(b.status, 'succeeded'); assert.equal(b.runId, a.runId); assert.equal(b.attempts, 2)
  })
  test(`workflow contract [${name}]: an unknown key has no status`, async () => { assert.equal(await make(false).status('nope'), null) })
}
workflowContract('fake LangGraph runtime', fakeLangGraph)
// The local executor (portal.workflow_runs) satisfies the same contract against Postgres: DB test "workflow idempotency".

// ------------------------------------------------------------------ Keycloak (identity)
process.env.KEYCLOAK_ISSUER = 'https://idp.example.test/realms/wigmore'
process.env.KEYCLOAK_PORTAL_CLIENT_ID = 'wigmore-portal'
const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
__setJwks(createLocalJWKSet({ keys: [jwk] }))
const sign = (claims: Record<string, unknown>, o: { iss?: string; aud?: string | string[]; exp?: string } = {}) => {
  const j = new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(o.iss ?? process.env.KEYCLOAK_ISSUER!).setSubject(typeof claims.sub === 'string' ? claims.sub : 'user-1').setIssuedAt().setExpirationTime(o.exp ?? '5m')
  return (o.aud ? j.setAudience(o.aud) : j).sign(privateKey)
}
type TokOpts = { roles?: string[]; aud?: string | string[]; iss?: string; nonce?: string; azp?: string; exp?: string; atAud?: string | string[] | null; typ?: string | null; idAzp?: string; atSub?: string }
const tokens = async (o: TokOpts = {}) => ({
  id_token: await sign({ nonce: o.nonce ?? 'n1', typ: 'ID', ...(o.idAzp ? { azp: o.idAzp } : {}) }, { aud: o.aud ?? 'wigmore-portal', iss: o.iss, exp: o.exp }),
  access_token: await sign({ azp: o.azp ?? 'wigmore-portal', ...(o.typ === null ? {} : { typ: o.typ ?? 'Bearer' }), ...(o.atSub ? { sub: o.atSub } : {}),
    realm_access: { roles: o.roles ?? ['portal-customer', 'offline_access', 'portal-superuser'] } },
    { iss: o.iss, exp: o.exp, aud: o.atAud === null ? undefined : (o.atAud ?? ['wigmore-portal', 'account']) }),
})
const keycloakAdapter: IdentityProvider = { identity: (t, nonce) => identityFromTokens(t, nonce) }
/** Fake IdP: what a test double for the real realm returns, with the same failure semantics (throws = not signed in). */
const fakeKeycloak: IdentityProvider = { identity: async (t, nonce) => {
  const [, body] = t.access_token.split('.'); const at = JSON.parse(Buffer.from(body, 'base64url').toString())
  const [, ib] = t.id_token.split('.'); const id = JSON.parse(Buffer.from(ib, 'base64url').toString())
  if (id.aud !== 'wigmore-portal' || id.iss !== process.env.KEYCLOAK_ISSUER || (nonce !== undefined && id.nonce !== nonce) || id.exp * 1000 < Date.now()) throw new Error('rejected')
  const atAud = Array.isArray(at.aud) ? at.aud : [at.aud]
  if (!atAud.includes('wigmore-portal') || at.azp !== 'wigmore-portal' || at.typ !== 'Bearer' || at.sub !== id.sub || at.iss !== id.iss) throw new Error('rejected')
  if (id.azp !== undefined && id.azp !== 'wigmore-portal') throw new Error('rejected')
  return { sub: id.sub, roles: (at.realm_access?.roles ?? []).filter((r: string) => r.startsWith('portal-')).map((r: string) => r.slice(7)).filter((r: string) => ['customer', 'prospect', 'gainsight_ae', 'consultant', 'partner', 'approver', 'experience_admin'].includes(r)) }
} }
const identityContract = (name: string, idp: IdentityProvider) => {
  test(`identity contract [${name}]: valid tokens give the subject and only known portal roles`, async () => {
    assert.deepEqual(await idp.identity(await tokens(), 'n1'), { sub: 'user-1', roles: ['customer'] })
  })
  test(`identity contract [${name}]: wrong audience, wrong issuer, nonce mismatch and expired tokens are refused`, async () => {
    await assert.rejects(idp.identity(await tokens({ aud: 'another-client' }), 'n1'))
    await assert.rejects(idp.identity(await tokens({ iss: 'https://evil.example.test/realms/x' }), 'n1'))
    await assert.rejects(idp.identity(await tokens(), 'other-nonce'))
    await assert.rejects(idp.identity(await tokens({ exp: '-10m' }), 'n1'))
  })
  test(`identity contract [${name}]: an identity never carries organisation access`, async () => {
    const r = await idp.identity(await tokens(), 'n1') as Record<string, unknown>
    assert.deepEqual(Object.keys(r).sort(), ['roles', 'sub'])
  })
  test(`identity contract [${name}]: access token without the portal audience, for another client (azp), not typ Bearer, or for another subject is refused`, async () => {
    await assert.rejects(idp.identity(await tokens({ atAud: null }), 'n1'), undefined, 'no aud')
    await assert.rejects(idp.identity(await tokens({ atAud: 'account' }), 'n1'), undefined, 'aud account only')
    await assert.rejects(idp.identity(await tokens({ atAud: ['other-client', 'account'] }), 'n1'), undefined, 'aud other client')
    await assert.rejects(idp.identity(await tokens({ azp: 'other' }), 'n1'), undefined, 'azp other')
    await assert.rejects(idp.identity(await tokens({ typ: 'ID' }), 'n1'), undefined, 'typ ID')
    await assert.rejects(idp.identity(await tokens({ typ: null }), 'n1'), undefined, 'no typ')
    await assert.rejects(idp.identity(await tokens({ atSub: 'user-2' }), 'n1'), undefined, 'other subject')
    await assert.rejects(idp.identity(await tokens({ idAzp: 'other' }), 'n1'), undefined, 'id token azp other')
  })
  test(`identity contract [${name}]: an access token whose aud lists the portal among others is accepted`, async () => {
    assert.deepEqual(await idp.identity(await tokens({ atAud: ['account', 'wigmore-portal'] }), 'n1'), { sub: 'user-1', roles: ['customer'] })
  })
}
identityContract('Keycloak adapter (local JWKS)', keycloakAdapter)
identityContract('fake Keycloak IdP', fakeKeycloak)
test('identity: an access token for another client (azp) is refused by the adapter', async () => {
  await assert.rejects(keycloakAdapter.identity(await tokens({ azp: 'other' }), 'n1'))
})
