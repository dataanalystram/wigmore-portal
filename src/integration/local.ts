/** Local deterministic adapters for the Axiom ports. No network, no LLM. */
import type pg from 'pg'
import { recommend, type Pathway } from '../engine/recommend'
import type { Tx } from '../db/withActor'
import type { AxiomPorts, AuthorisedContext, WorkflowRun } from './ports'

export type ObjectiveDef = { key: string; keywords: string[]; title: string }

/** Keyword classifier: score = matched keyword count; ties broken by objective order. Below 1 match: no match. */
export function classifyText(text: string, objectives: ObjectiveDef[]) {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')} `
  return objectives
    .map((o, i) => { const matched = o.keywords.filter((k) => t.includes(` ${k.toLowerCase()}`)); return { objectiveKey: o.key, score: matched.length, matched, i } })
    .filter((m) => m.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).map(({ i: _i, ...m }) => m)
}

/** Idempotent executor: one row per idempotency key (UNIQUE). A repeat returns the first run and does nothing. */
export async function executeOnce(tx: Tx | pg.PoolClient, ctx: AuthorisedContext, workflowKey: string, idempotencyKey: string, work: () => Promise<Record<string, unknown>>): Promise<WorkflowRun> {
  const ins = await tx.query(`INSERT INTO portal.workflow_runs (org_id, journey_id, workflow_key, idempotency_key, status) VALUES ($1,$2,$3,$4,'running')
    ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [ctx.orgId, ctx.journeyId, workflowKey, idempotencyKey])
  if (!ins.rowCount) {
    const r = (await tx.query('SELECT id, status, attempts FROM portal.workflow_runs WHERE idempotency_key = $1', [idempotencyKey])).rows[0]
    if (r?.status === 'failed') { // retry a failed run in place, never a second row
      await tx.query("UPDATE portal.workflow_runs SET status = 'running', attempts = attempts + 1, updated_at = now() WHERE id = $1", [r.id])
      return finish(tx, r.id, r.attempts + 1, work)
    }
    return { runId: r?.id, status: r?.status, attempts: r?.attempts ?? 1, duplicate: true }
  }
  return finish(tx, ins.rows[0].id, 1, work)
}
async function finish(tx: Tx | pg.PoolClient, id: string, attempts: number, work: () => Promise<Record<string, unknown>>): Promise<WorkflowRun> {
  try {
    const result = await work()
    await tx.query("UPDATE portal.workflow_runs SET status = 'succeeded', result = $2, updated_at = now() WHERE id = $1", [id, result])
    return { runId: id, status: 'succeeded', attempts, duplicate: false }
  } catch {
    await tx.query("UPDATE portal.workflow_runs SET status = 'failed', updated_at = now() WHERE id = $1", [id])
    return { runId: id, status: 'failed', attempts, duplicate: false }
  }
}

export function localPorts(deps: { objectives: ObjectiveDef[]; pathways: Pathway[]; tx?: Tx }): AxiomPorts {
  return {
    classifier: { classify: async (text) => ({ source: 'seeded-deterministic', matches: classifyText(text, deps.objectives) }) },
    context: { resolve: async (ctx) => ({ source: 'seeded-deterministic', facts: Object.entries(ctx.answers).filter(([, a]) => a.state === 'answered').map(([k, a]) => ({ key: k, value: JSON.stringify(a.value) })) }) },
    ontology: { evaluate: async (ctx) => ({ source: 'seeded-deterministic', capabilities: deps.pathways.filter((p) => p.objectiveKeys.includes(ctx.objectiveKey)).map((p) => p.key), gaps: Object.entries(ctx.answers).filter(([, a]) => a.state === 'unknown').map(([k]) => k) }) },
    recommender: { recommend: async (ctx) => recommend(ctx.objectiveKey, deps.pathways, ctx.answers) },
    workflowSelector: { select: async (_ctx, pathwayKey) => ({ source: 'seeded-deterministic', workflowKey: `wf:${pathwayKey}` }) },
    executor: { execute: async (ctx, wf, key) => { if (!deps.tx) throw new Error('executor needs a transaction'); return executeOnce(deps.tx, ctx, wf, key, async () => ({ workflow: wf })) } },
    workflowStatus: { status: async (key) => { if (!deps.tx) return null; const r = (await deps.tx.query('SELECT id, status, attempts FROM portal.workflow_runs WHERE idempotency_key = $1', [key])).rows[0]; return r ? { runId: r.id, status: r.status, attempts: r.attempts, duplicate: false } : null } },
    evidence: { record: async () => ({ source: 'seeded-deterministic', accepted: true }) },
  }
}

// ---- M10 decisioning boundary: local adapter + the guard every adapter's answer passes through.
import { ALLOWED_ACTIONS, decide, NEUTRAL_DEFAULT, type Decision, type DecisionInput } from '../engine/decision'
import type { DecisioningService } from './ports'
/**
 * Fail closed on whatever a decisioning adapter returns: no decision without authorisation, an action outside
 * ALLOWED_ACTIONS or a rule the portal did not supply becomes the neutral default. A remote engine can never widen access.
 */
export function guardDecision(input: DecisionInput, d: Decision | null): Decision | null {
  if (!input.authorized) return null
  if (!d) return null
  const known = new Set(input.rules.map((r) => `${r.ruleId}@${r.version}`))
  const okAction = (ALLOWED_ACTIONS as readonly string[]).includes(d.action?.type)
  const okRule = d.rule === null || known.has(`${d.rule.ruleId}@${d.rule.version}`)
  if (okAction && okRule) return d
  return { outcome: 'default', rule: null, action: NEUTRAL_DEFAULT, channel: 'portal', evaluated: d.evaluated ?? [], reason: `adapter answer refused (${!okAction ? 'action not allowed' : 'unknown rule'}); neutral default` }
}
export const localDecisioning: DecisioningService = { decide: async (input) => ({ source: 'seeded-deterministic', decision: guardDecision(input, decide(input)) }) }
