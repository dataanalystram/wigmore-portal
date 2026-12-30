import { evaluate, specificity } from './conditions'
import type { Answers, Condition } from './types'

export type RoadmapStage = { stage: string; workstream: string; milestones: string[]; dependsOn?: string[]; effortDays: number }
export type Pathway = {
  key: string; objectiveKeys: string[]; title: string; why: string
  conditions: Condition | null; priority: number
  requires?: string[]          // qids that must be answered (not unknown) for a confident recommendation
  prerequisites: string[]; dependencies: string[]; risks: string[]; benefits: string[]; nextSteps: string[]
  roadmap: RoadmapStage[]; packageKey?: string; ontologyRef?: string
}
export type Recommendation = {
  source: 'seeded-deterministic'       // never presented as ontology-backed (prompt §12)
  primary: Pathway | null
  alternatives: { key: string; title: string; why: string }[]
  confidence: 'confident' | 'needs_validation' | 'insufficient_evidence'
  unresolved: string[]
  explanation: string[]
}

export function recommend(objectiveKey: string, pathways: Pathway[], answers: Answers): Recommendation {
  const candidates = pathways.filter((p) => p.objectiveKeys.includes(objectiveKey))
  const explanation: string[] = []
  const matched = candidates.filter((p) => {
    const ok = evaluate(p.conditions, answers)
    explanation.push(`${p.key}: ${ok ? 'conditions met' : 'conditions not met'}`)
    return ok
  }).sort((a, b) => b.priority - a.priority || specificity(b.conditions) - specificity(a.conditions) || a.key.localeCompare(b.key))
  const primary = matched[0] ?? null
  if (!primary) return { source: 'seeded-deterministic', primary: null, alternatives: [], confidence: 'insufficient_evidence', unresolved: [], explanation: [...explanation, 'No pathway matched: route to a consultant; do not promise an outcome.'] }
  const unresolved = (primary.requires ?? []).filter((q) => answers[q]?.state !== 'answered')
  return {
    source: 'seeded-deterministic', primary,
    alternatives: matched.slice(1, 3).map((p) => ({ key: p.key, title: p.title, why: p.why })),
    confidence: unresolved.length ? 'needs_validation' : 'confident', unresolved,
    explanation: [...explanation, `Selected ${primary.key} (priority ${primary.priority}).`],
  }
}

/** Roadmap: stages in order with cumulative effort and dates from a start date (weekdays not modelled; estimate only). */
export function buildRoadmap(p: Pathway, start: Date) {
  let day = 0
  const stages = p.roadmap.map((s) => {
    const from = new Date(start.getTime() + day * 86_400_000)
    day += s.effortDays
    const to = new Date(start.getTime() + day * 86_400_000)
    return { ...s, start: from.toISOString().slice(0, 10), end: to.toISOString().slice(0, 10) }
  })
  return { pathwayKey: p.key, title: p.title, stages, totalEffortDays: day, prerequisites: p.prerequisites, dependencies: p.dependencies, risks: p.risks, expectedOutcomes: p.benefits, nextActions: p.nextSteps, estimate: true }
}
