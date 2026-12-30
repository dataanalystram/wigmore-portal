/**
 * Axiom integration boundary (prompt §18). The portal depends ONLY on these interfaces. Today every port has a local
 * deterministic adapter (src/integration/local.ts); Neo4j/Axiom/LangGraph adapters can replace them without touching
 * the UI. Every result names its `source` so seeded output is never presented as ontology-backed.
 * Contract: callers pass only ALREADY-AUTHORISED context. Ports never query tenant data themselves
 * (Postgres RLS does not protect Neo4j records, prompt §19).
 */
import type { Answers } from '../engine/types'
import type { Recommendation } from '../engine/recommend'

export type Source = 'seeded-deterministic' | 'axiom'
export type AuthorisedContext = { orgId: string; orgKind: string; journeyId: string; objectiveKey: string; answers: Answers }

export interface ObjectiveClassifier { classify(text: string): Promise<{ source: Source; matches: { objectiveKey: string; score: number; matched: string[] }[] }> }
export interface BusinessContextResolver { resolve(ctx: AuthorisedContext): Promise<{ source: Source; facts: { key: string; value: string }[] }> }
export interface OntologyEvaluator { evaluate(ctx: AuthorisedContext): Promise<{ source: Source; capabilities: string[]; gaps: string[] }> }
export interface RecommendationGenerator { recommend(ctx: AuthorisedContext): Promise<Recommendation> }
export interface WorkflowSelector { select(ctx: AuthorisedContext, pathwayKey: string): Promise<{ source: Source; workflowKey: string }> }
export type WorkflowRun = { runId: string; status: 'running' | 'succeeded' | 'failed'; attempts: number; duplicate: boolean }
export interface WorkflowExecutor { execute(ctx: AuthorisedContext, workflowKey: string, idempotencyKey: string): Promise<WorkflowRun> }
export interface WorkflowStatusReader { status(idempotencyKey: string): Promise<WorkflowRun | null> }
export interface OutcomeEvidenceSink { record(ctx: AuthorisedContext, evidence: { metric: string; actual: number; label: string }): Promise<{ source: Source; accepted: boolean }> }

export type AxiomPorts = {
  classifier: ObjectiveClassifier; context: BusinessContextResolver; ontology: OntologyEvaluator; recommender: RecommendationGenerator
  workflowSelector: WorkflowSelector; executor: WorkflowExecutor; workflowStatus: WorkflowStatusReader; evidence: OutcomeEvidenceSink
}

// ---- M10: the remaining boundaries as explicit ports (requirement 10). Real adapters are not built (Requires Mark);
// contract tests (scripts/contract-test.ts) run the same contract against the local adapter and against fakes.
import type { Decision, DecisionInput } from '../engine/decision'
/** Axiom decisioning: may replace the local engine. Contract: unauthorised → null; only allowed actions; only given rules. */
export interface DecisioningService { decide(input: DecisionInput): Promise<{ source: Source; decision: Decision | null }> }
/** Keycloak: verifies tokens and returns the subject and portal roles. Organisation access never comes from here. */
export interface IdentityProvider { identity(tokens: { id_token: string; access_token: string }, nonce?: string): Promise<{ sub: string; roles: string[] }> }
