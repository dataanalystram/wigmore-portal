import { createHash } from 'node:crypto'

/**
 * Governed commercial workflow (prompt §16): Draft → Review → Authorised approval → Approved version.
 * Review has three outcomes: approve, return for changes (author revises → new version → resubmits) or decline
 * (terminal for that proposal; a new draft can be prepared). docs/WORKFLOW.md §4 has the full state machine.
 */
export type ProposalStatus = 'draft' | 'in_review' | 'changes_requested' | 'approved' | 'accepted' | 'withdrawn' | 'rejected'
export type CommercialAction = 'submit' | 'approve' | 'request_changes' | 'reject' | 'revise' | 'accept' | 'withdraw'
/** Statuses after which a proposal never changes again; the journey may start a new draft after rejected/withdrawn. */
export const TERMINAL: ProposalStatus[] = ['accepted', 'rejected', 'withdrawn']
/** Review decisions that must carry a comment for the author. */
export const NEEDS_COMMENT: CommercialAction[] = ['request_changes', 'reject']
export type Capability = 'author' | 'approver' | 'customer'

const T: Record<CommercialAction, { from: ProposalStatus[]; to: ProposalStatus; by: Capability[] }> = {
  // A returned version is revised (new version, status draft) before it can be submitted again: resubmitting the
  // unchanged content would make the review meaningless, and each approver reviews a version once (approvals UNIQUE).
  submit: { from: ['draft'], to: 'in_review', by: ['author'] },
  approve: { from: ['in_review'], to: 'approved', by: ['approver'] },
  request_changes: { from: ['in_review'], to: 'changes_requested', by: ['approver'] },
  reject: { from: ['in_review'], to: 'rejected', by: ['approver'] },
  revise: { from: ['changes_requested', 'draft'], to: 'draft', by: ['author'] },
  accept: { from: ['approved'], to: 'accepted', by: ['customer'] },
  withdraw: { from: ['draft', 'in_review', 'changes_requested'], to: 'withdrawn', by: ['author'] },
}

export function transition(status: ProposalStatus, action: CommercialAction, caps: Capability[], opts: { isVersionAuthor?: boolean } = {}):
  { ok: true; to: ProposalStatus } | { ok: false; error: string } {
  const t = T[action]
  if (!t) return { ok: false, error: 'unknown action' }
  if (!t.from.includes(status)) return { ok: false, error: `cannot ${action} a proposal that is ${status}` }
  if (!t.by.some((c) => caps.includes(c))) return { ok: false, error: `not authorised to ${action}` }
  if ((action === 'approve' || action === 'request_changes' || action === 'reject') && opts.isVersionAuthor) return { ok: false, error: 'an approver cannot review their own version' }
  return { ok: true, to: t.to }
}

/** Canonical JSON (sorted keys) → sha256. Same idea as the site's trust fingerprints. */
export const canonical = (v: unknown): string =>
  v === null || typeof v !== 'object' ? JSON.stringify(v)
    : Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
    : `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
export const fingerprint = (body: unknown) => createHash('sha256').update(canonical(body)).digest('hex')

export type PackageLine = { activity: string; days: number; dayRateEur: number }
export type Package = { key: string; name: string; fictional: true; lines: PackageLine[] }
/** Fictional pricing only. Throws if a package is not flagged fictional (prompt §16: no real pricing without approval). */
export function priceDraft(pkg: Package) {
  if (pkg.fictional !== true) throw new Error('only fictional demonstration packages may be priced in the prototype')
  const lines = pkg.lines.map((l) => ({ ...l, totalEur: Math.round(l.days * l.dayRateEur) }))
  return { fictional: true as const, label: 'FICTIONAL DEMO PRICING: not a Wigmore offer', currency: 'EUR', lines, totalEur: lines.reduce((s, l) => s + l.totalEur, 0) }
}
