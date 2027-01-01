/**
 * In-app engagement, multichannel delivery, consented behavioural events and the evidence trace (M10).
 * Reuses what exists: Payload rules + engagement templates (configuration), the pure decision engine, decision_logs,
 * journey_events (append-only, RLS) and engagements (dedupe_key UNIQUE). No new platform, table or identifier.
 *
 * Trace: event → rule evaluation (decision_logs: rule id, version, reasons, correlation id) → selection → impression
 * (journey_events engagement_impression, data.correlationId) → interaction / dismissal / completion (journey_events
 * engagement_clicked | engagement_dismissed | engagement_completed) → journey outcome (the journey's later events and stage).
 */
import { evaluate } from '../engine/conditions'
import type { Placement, Trigger } from '../engine/decision'
import { planDelivery, type ChannelTemplate, type Recipient } from '../engine/channels'
import type { Condition, Ctx } from '../engine/types'
import { performanceGranted, TRACK_TOKEN } from '../lib/consent'
import * as cfg from './config'
import * as repo from './repo'
import { HttpError, journeyHref, renderAction, runDecision } from './services'
import { has, UUID, type Actor } from './types'
import { routeHelpRequest } from './actions'
import type { Tx } from '../db/withActor'

export type EngagementView = {
  placement: Placement; kind: cfg.EngagementTemplate['kind']; ruleId: string; ruleVersion: number; correlationId: string; templateKey: string
  journeyId: string | null; title: string; body: string; cta: { label: string; href: string } | null; dismissible: boolean; anchor: string | null
  steps: { key: string; label: string; done: boolean }[]
}
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '')

/** Impression/interaction rows live in journey_events, which needs an organisation: the journey's, else the actor's first. */
const orgFor = (a: Actor, j?: { org_id: string } | null) => j?.org_id ?? a.orgIds[0] ?? null

/** One decision per placement; the winner renders its Payload engagement template. Each shown engagement logs an impression. */
export async function selectEngagements(t: Tx, a: Actor, trigger: Trigger, o: { journey?: repo.Journey | null; ctx: Ctx; refs?: { delayed?: string | null; approved?: string | null }; placements: Placement[] }): Promise<EngagementView[]> {
  const all = await cfg.rules()
  const out: EngagementView[] = []
  for (const placement of o.placements) {
    const d = await runDecision(t, a, trigger, { journey: o.journey, ctx: o.ctx, slot: placement, rules: all, refs: o.refs })
    if (!d || d.outcome === 'default' || !d.rule || !d.correlationId || d.action.type !== 'show_engagement' || !d.action.templateKey) continue
    const tpl = await cfg.engagementTemplate(d.action.templateKey)
    if (!tpl || tpl.channel !== 'in_app') continue
    const vars = { name: a.name, objective: o.journey?.objective_text ?? o.journey?.objective_key ?? 'your objective' }
    const href = tpl.ctaHref ? renderAction({ type: 'show_engagement', href: tpl.ctaHref }, o.journey, o.refs).href ?? null : null
    const view: EngagementView = { placement, kind: tpl.kind, ruleId: d.rule.ruleId, ruleVersion: d.rule.version, correlationId: d.correlationId, templateKey: tpl.key, journeyId: o.journey?.id ?? null,
      title: fill(tpl.subject, vars), body: fill(tpl.body, vars), cta: tpl.ctaLabel && href ? { label: tpl.ctaLabel, href } : null, dismissible: tpl.dismissible, anchor: tpl.anchor,
      steps: tpl.steps.map((s) => ({ key: s.key, label: s.label, done: evaluate(s.done as Condition, {}, o.ctx) })) }
    const org = orgFor(a, o.journey)
    if (org) await repo.event(t, a, org, o.journey?.id ?? null, 'engagement_impression', { ruleId: view.ruleId, ruleVersion: view.ruleVersion, correlationId: view.correlationId, templateKey: view.templateKey, placement })
    out.push(view)
  }
  return out
}

/**
 * An interaction with a shown engagement. The correlation id must belong to a decision this actor can see (RLS) for that
 * rule, so nobody can write interactions for another tenant or for an engagement they were never shown.
 */
export async function recordInteraction(a: Actor, input: { kind: 'clicked' | 'dismissed' | 'completed'; correlationId: string; ruleId: string }) {
  return repo.tx(a, async (t) => {
    const d = UUID.test(input.correlationId) ? (await t.query(`SELECT org_id, journey_id, rule_id, rule_version, actor FROM portal.decision_logs WHERE correlation_id = $1 AND rule_id = $2 LIMIT 1`, [input.correlationId, input.ruleId])).rows[0] : null
    if (!d || d.actor !== a.principalId) throw new HttpError(404, 'This item is not available to you.')
    const org = d.org_id ?? a.orgIds[0] ?? null
    if (!org) return { recorded: false }
    // Security F16: one interaction per person, kind and decision, decided by the unique index journey_events_interaction_once
    // (db/portal/008) rather than a check-then-insert, which parallel requests all passed.
    const r = await t.query(`INSERT INTO portal.journey_events (org_id, journey_id, event, actor, data) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [org, d.journey_id, `engagement_${input.kind}`, a.principalId, { ruleId: d.rule_id, ruleVersion: d.rule_version, correlationId: input.correlationId }])
    return { recorded: r.rowCount === 1 }
  })
}

/** In-app notices delivered to this person on this journey (channel in_app), until they dismiss them (status read). */
export async function inAppNotices(t: Tx, a: Actor, journeyId: string) {
  return (await t.query(`SELECT id, subject, body, template_key, rule_id, rule_version, created_at FROM portal.engagements WHERE recipient = $1 AND journey_id = $2 AND channel = 'in_app' AND status = 'delivered' ORDER BY created_at DESC LIMIT 3`, [a.principalId, journeyId])).rows
}
export async function dismissNotice(a: Actor, id: string) {
  return repo.tx(a, async (t) => {
    const r = UUID.test(id) ? await t.query(`UPDATE portal.engagements SET status = 'read' WHERE id = $1 AND recipient = $2 AND channel = 'in_app' AND status = 'delivered' RETURNING org_id, journey_id, rule_id, rule_version`, [id, a.principalId]) : null
    const row = r?.rows[0]
    if (!row) throw new HttpError(404, 'This item is not available to you.')
    await repo.event(t, a, row.org_id, row.journey_id, 'engagement_dismissed', { ruleId: row.rule_id, ruleVersion: row.rule_version, engagementId: id })
    return { ok: true }
  })
}

/**
 * Multichannel (requirement 5): a customer asks for help on a journey. One event, one decision (rule help-request-route),
 * then planDelivery() picks per channel and recipient: portal message and in-app notice to the customer, an internal
 * notice to each delegated consultant, an email PREVIEW to the customer only with the service-email preference on.
 * Consent, preferences, authorisation, suppression, the frequency cap and the dedupe key are all applied and recorded.
 */
export async function requestHelp(a: Actor, journeyId: string, input: { note?: string }) {
  if (!has(a, 'customer', 'prospect')) throw new HttpError(403, 'Only the customer can ask for help on their journey.')
  return repo.tx(a, async (t) => {
    const j = await repo.getJourney(t, a, journeyId)
    if (!j || !a.orgIds.includes(j.org_id)) throw new HttpError(404, 'This item is not available to you.')
    await repo.event(t, a, j.org_id, j.id, 'help_requested', { stage: j.stage })
    await routeHelpRequest(t, a, j) // M11 item 4: an assigned action for each delegated consultant (once per journey per day)
    const d = await runDecision(t, a, 'help_requested', { journey: j, ctx: { journeyClosed: j.status !== 'active' } })
    if (!d || d.outcome !== 'selected' || !d.rule) return { deliveries: [], decision: d?.outcome ?? 'none' }
    const keys = [d.action.templateKey, ...((d.action as { templateKeys?: string[] }).templateKeys ?? [])].filter((k): k is string => !!k)
    const tpls = await cfg.engagementTemplates(keys)
    const rules = await cfg.rules()
    const rule = rules.find((r) => r.ruleId === d.rule!.ruleId)
    const cap = { max: rule?.frequency?.cap ?? 3, windowHours: rule?.frequency?.windowHours ?? 168 }
    const sent = (await t.query(`SELECT channel, recipient, count(*)::int AS n FROM portal.engagements WHERE journey_id = $1 AND template_key = ANY($2::text[]) AND status IN ('delivered','previewed','read') AND created_at > now() - make_interval(hours => $3) GROUP BY 1, 2`, [j.id, keys, cap.windowHours])).rows
    const consultants: Recipient[] = (await t.query('SELECT * FROM portal.org_consultants($1)', [j.org_id])).rows.map((r) => ({ id: r.principal_id, name: r.display_name, role: 'consultant' as const }))
    const self: Recipient = { id: a.principalId, name: a.name, role: 'self' }
    const templates: ChannelTemplate[] = tpls.map((x) => ({ channel: x.channel, templateKey: x.key, purpose: x.purpose, audience: (x.anchor === 'consultant' || x.anchor === 'gainsight_ae' ? x.anchor : 'self') as ChannelTemplate['audience'] }))
    const plan = planDelivery({ event: 'help_requested', journeyId: j.id, ruleId: d.rule.ruleId, ruleVersion: d.rule.version, periodKey: new Date().toISOString().slice(0, 10), authorised: true, self, consultants, aes: [],
      prefs: { serviceEmail: a.preferences.serviceEmail === true }, suppressedBecause: j.status !== 'active' ? 'journey is closed' : null,
      sentInWindow: Object.fromEntries(sent.map((r) => [`${r.channel}:${r.recipient}`, r.n])), cap, templates })
    const vars = (r: Recipient | null) => ({ name: r?.name ?? '', customer: a.name, objective: j.objective_text ?? j.objective_key, link: `${process.env.PORTAL_ORIGIN ?? ''}${journeyHref(j.id)}`, note: (input.note ?? '').slice(0, 300) })
    const results = []
    for (const p of plan) {
      const tpl = tpls.find((x) => x.key === p.templateKey)!
      const ok = await repo.engage(t, { orgId: j.org_id, journeyId: j.id, recipient: p.recipient?.id ?? null, channel: p.channel, templateKey: p.templateKey, ruleId: d.rule.ruleId, ruleVersion: d.rule.version, purpose: p.purpose,
        status: p.status, reason: p.reason, subject: fill(tpl.subject, vars(p.recipient)), body: fill(tpl.body, vars(p.recipient)), dedupeKey: p.dedupeKey })
      results.push({ channel: p.channel, recipient: p.recipient?.role ?? null, status: ok ? p.status : 'duplicate_suppressed', reason: ok ? p.reason : 'already sent today (dedupe key)' })
    }
    await repo.audit(t, a, 'request_help', 'journey', j.id, 'allowed', j.org_id)
    return { decision: d.outcome, ruleId: d.rule.ruleId, ruleVersion: d.rule.version, correlationId: d.correlationId, deliveries: results }
  })
}

/**
 * The website's /track schema inside the portal (requirement 3): {event, assetKey, path}, same token rule and bounds,
 * collected ONLY when the wig_consent cookie grants performance for the current policy (performanceGranted, mirrored from
 * the site). Stored as journey_events `web:<event>` of the signed-in person (no browser id, no new table). Without
 * consent nothing is stored and nothing behavioural is used for decisions.
 */
const WEB_EVENTS = ['page_view', 'cta_clicked', 'document_card_clicked', 'click']
export async function trackEvent(a: Actor, consentRaw: string | undefined, input: { event: string; assetKey: string; path?: string }) {
  if (!performanceGranted(consentRaw)) return { collected: false, reason: 'no performance consent' }
  if (!WEB_EVENTS.includes(input.event) || !TRACK_TOKEN.test(input.assetKey)) throw new HttpError(400, 'Unknown event.')
  const org = a.orgIds[0]
  if (!org) return { collected: false, reason: 'no organisation context' }
  const path = input.path && input.path.startsWith('/') ? input.path.split(/[?#]/)[0].slice(0, 200) : undefined
  await repo.tx(a, (t) => repo.event(t, a, org, null, `web:${input.event}`, { assetKey: input.assetKey, ...(path ? { path } : {}), source: 'track' }))
  return { collected: true }
}

// ---------------------------------------------------------------- evidence (requirement 6)
export type EvidenceFilters = { ruleId?: string; trigger?: string; outcome?: string; event?: string; days?: number }
/**
 * Decisions with their engagement events, joined by correlation id, for internal and admin personas only. Runs under
 * the actor's RLS scope: a consultant sees delegated customers, an approver assigned organisations, an administrator
 * only their own (organisation-less) simulations. Tenant safety is the database's, not a filter here.
 */
export async function evidence(a: Actor, f: EvidenceFilters) {
  if (!has(a, 'consultant', 'approver', 'gainsight_ae', 'experience_admin')) throw new HttpError(403, 'Internal personas only.')
  const days = Math.min(Math.max(f.days ?? 30, 1), 400)
  return repo.tx(a, async (t) => {
    const params: unknown[] = [days]
    const where = [`d.at > now() - make_interval(days => $1)`]
    if (f.ruleId) { params.push(f.ruleId); where.push(`d.rule_id = $${params.length}`) }
    if (f.trigger) { params.push(f.trigger); where.push(`d.trigger = $${params.length}`) }
    if (f.outcome) { params.push(f.outcome); where.push(`d.outcome = $${params.length}`) }
    // nosemgrep: portal-sql-string-interpolation -- every WHERE clause above is a constant with a $n placeholder; values are parameters
    const decisions = (await t.query(`SELECT d.correlation_id, d.trigger, d.rule_id, d.rule_version, d.outcome, d.reason, d.at, d.journey_id, j.stage AS journey_stage, j.objective_key, o.name AS org_name
      FROM portal.decision_logs d LEFT JOIN portal.journeys j ON j.id = d.journey_id LEFT JOIN portal.organizations o ON o.id = d.org_id
      WHERE ${where.join(' AND ')} ORDER BY d.at DESC, d.id DESC LIMIT 150`, params)).rows
    const ids = decisions.map((d) => d.correlation_id)
    const evs = ids.length ? (await t.query(`SELECT event, data->>'correlationId' AS correlation_id, at FROM portal.journey_events WHERE event LIKE 'engagement\\_%' AND data->>'correlationId' = ANY($1::text[])`, [ids])).rows : []
    const byCorr = new Map<string, { event: string; at: Date }[]>()
    for (const e of evs) byCorr.set(e.correlation_id, [...(byCorr.get(e.correlation_id) ?? []), e])
    const rows = decisions.map((d) => {
      const list = byCorr.get(d.correlation_id) ?? []
      const n = (k: string) => list.filter((e) => e.event === `engagement_${k}`).length
      return { ...d, impressions: n('impression'), clicks: n('clicked'), dismissals: n('dismissed'), completions: n('completed') }
    }).filter((r) => !f.event || (f.event === 'impression' ? r.impressions : f.event === 'clicked' ? r.clicks : f.event === 'dismissed' ? r.dismissals : f.event === 'completed' ? r.completions : 0) > 0)
    const deliveries = (await t.query(`SELECT channel, status, template_key, rule_id, rule_version, reason, created_at FROM portal.engagements WHERE created_at > now() - make_interval(days => $1) ORDER BY created_at DESC LIMIT 60`, [days])).rows
    const totals = { decisions: rows.length, impressions: rows.reduce((s, r) => s + r.impressions, 0), clicks: rows.reduce((s, r) => s + r.clicks, 0), dismissals: rows.reduce((s, r) => s + r.dismissals, 0), completions: rows.reduce((s, r) => s + r.completions, 0), deliveries: deliveries.length }
    const ruleIds = (await t.query(`SELECT DISTINCT rule_id FROM portal.decision_logs WHERE rule_id IS NOT NULL AND at > now() - make_interval(days => $1) ORDER BY 1 LIMIT 200`, [days])).rows.map((r) => r.rule_id as string)
    return { rows, deliveries, totals, ruleIds }
  })
}

// ---------------------------------------------------------------- engagement-to-outcome evidence (M11 item 3)
import { chainReport, PROGRESSION_EVENTS, type ChainRow } from '../engine/evidence'
export { chainReport, PROGRESSION_EVENTS }
/**
 * The chain per decision: event (trigger) → rule evaluation (decision log: rule, version, outcome) → engagement shown
 * (impressions with its correlation id) → interaction (clicks, dismissals, completions, same correlation id) → journey
 * progression (the journey's later progression events) → measured outcome (result versions recorded later) → verification
 * (verified reviews recorded later). Joined on the existing decision correlation id and journey id; nothing new is stored.
 * Read under the actor's RLS scope. An observed sequence, not a causal attribution.
 */
export async function evidenceChain(a: Actor, f: { days?: number } = {}) {
  if (!has(a, 'consultant', 'approver', 'gainsight_ae', 'experience_admin')) throw new HttpError(403, 'Internal personas only.')
  const days = Math.min(Math.max(f.days ?? 30, 1), 400)
  return repo.tx(a, async (t) => {
    const rows = (await t.query(`
      SELECT d.correlation_id, d.trigger, d.rule_id, d.rule_version, d.outcome, d.at, d.journey_id, o.name AS org_name, j.objective_key,
        (SELECT count(*)::int FROM portal.journey_events e WHERE e.event = 'engagement_impression' AND e.data->>'correlationId' = d.correlation_id::text) AS impressions,
        (SELECT count(*)::int FROM portal.journey_events e WHERE e.event = 'engagement_clicked' AND e.data->>'correlationId' = d.correlation_id::text) AS clicks,
        (SELECT count(*)::int FROM portal.journey_events e WHERE e.event = 'engagement_dismissed' AND e.data->>'correlationId' = d.correlation_id::text) AS dismissals,
        (SELECT count(*)::int FROM portal.journey_events e WHERE e.event = 'engagement_completed' AND e.data->>'correlationId' = d.correlation_id::text) AS completions,
        COALESCE((SELECT array_agg(DISTINCT e.event) FROM portal.journey_events e WHERE e.journey_id = d.journey_id AND e.event = ANY($2::text[]) AND e.at > d.at), ARRAY[]::text[]) AS progression,
        (SELECT count(*)::int FROM portal.outcome_versions v WHERE v.journey_id = d.journey_id AND v.kind = 'result' AND v.created_at > d.at) AS measured,
        (SELECT count(*)::int FROM portal.outcome_verifications r WHERE r.journey_id = d.journey_id AND r.decision = 'verified' AND r.at > d.at) AS verified
      FROM portal.decision_logs d JOIN portal.journeys j ON j.id = d.journey_id LEFT JOIN portal.organizations o ON o.id = d.org_id
      WHERE d.journey_id IS NOT NULL AND d.rule_id IS NOT NULL AND d.outcome IN ('selected','fallback') AND d.at > now() - make_interval(days => $1)
      ORDER BY d.at DESC, d.id DESC LIMIT 300`, [days, [...PROGRESSION_EVENTS]])).rows as ChainRow[]
    return { rows: rows.map((r) => ({ ...r, progression: PROGRESSION_EVENTS.filter((e) => r.progression.includes(e)) })), report: chainReport(rows), days }
  })
}
