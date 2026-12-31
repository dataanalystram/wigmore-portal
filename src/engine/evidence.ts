/** Engagement-to-outcome evidence (M11 item 3): pure aggregation, unit-tested. Observed association, not causal attribution. */
/** Journey events that count as progression after an engagement (in the order a journey reaches them). */
export const PROGRESSION_EVENTS = ['discovery_completed', 'proposal_drafted', 'proposal_submitted', 'proposal_approved', 'proposal_accepted', 'measurement_started'] as const
export type ChainRow = {
  correlation_id: string; trigger: string; rule_id: string; rule_version: number; outcome: string; at: string; journey_id: string; org_name: string | null; objective_key: string | null
  impressions: number; clicks: number; dismissals: number; completions: number; progression: string[]; measured: number; verified: number
}
export type ChainReport = { eligible: number; shown: number; impressions: number; interacted: number; dismissed: number; completed: number; journeysShown: number; journeysProgressed: number; journeysMeasured: number; journeysVerified: number }
/** Counts with their denominators (shown on screen): decisions for the engagement funnel, distinct journeys for outcomes. */
export function chainReport(rows: Pick<ChainRow, 'journey_id' | 'impressions' | 'clicks' | 'dismissals' | 'completions' | 'progression' | 'measured' | 'verified'>[]): ChainReport {
  const shown = rows.filter((r) => r.impressions > 0)
  const js = new Set(shown.map((r) => r.journey_id))
  const anyIn = (pred: (r: (typeof rows)[number]) => boolean) => new Set(shown.filter(pred).map((r) => r.journey_id)).size
  return {
    eligible: rows.length, shown: shown.length, impressions: rows.reduce((s, r) => s + r.impressions, 0),
    interacted: shown.filter((r) => r.clicks + r.completions > 0).length, dismissed: shown.filter((r) => r.dismissals > 0).length, completed: shown.filter((r) => r.completions > 0).length,
    journeysShown: js.size, journeysProgressed: anyIn((r) => r.progression.length > 0), journeysMeasured: anyIn((r) => r.measured > 0), journeysVerified: anyIn((r) => r.verified > 0),
  }
}
