/** M11 unit tests: conversational discovery (deterministic reply reading over the same question sets and validation).
 * Run: npx tsx --test scripts/unit-m11-test.ts */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { confirmReply, datesIn, matchSingle, numbersIn, objectiveChoice, readReply, transcript } from '../src/engine/conversation'
import { progress, step, validateAnswer, visibleQuestions } from '../src/engine/discovery'
import type { Answers, Question, QuestionSet } from '../src/engine/types'
import { QUESTION_SETS } from '../src/seed/config-data'

const set = (k: string) => QUESTION_SETS.find((s) => s.key === k) as unknown as QuestionSet
const qOf = (k: string, qid: string) => set(k).questions.find((q) => q.qid === qid) as Question

test('conversation: single choice answers on an exact label, a value, an option number, or a clear unique word', () => {
  const lms = qOf('education', 'lms_status')
  assert.deepEqual(readReply(lms, 'Yes, Skilljar'), { kind: 'answer', input: { state: 'answered', value: 'skilljar' }, echo: 'Yes, Skilljar' })
  assert.equal((readReply(lms, 'skilljar') as { input: { value: string } }).input.value, 'skilljar')
  assert.equal((readReply(lms, '3') as { input: { value: string } }).input.value, 'other')
  assert.equal(readReply(lms, '9').kind, 'choose', 'an option number out of range is not guessed')
  const vis = qOf('retention', 'visibility')
  assert.equal(readReply(vis, 'Spreadsheets and CRM reports').kind, 'answer')
})

test('conversation: ambiguous single-choice replies ask to confirm or to pick, never guess', () => {
  const lms = qOf('education', 'lms_status')
  const yes = readReply(lms, 'yes')
  assert.equal(yes.kind, 'choose', '"yes" fits two options')
  assert.deepEqual((yes as { options: { value: string }[] }).options.map((o) => o.value), ['skilljar', 'other'])
  const no = readReply(lms, 'no')
  assert.equal(no.kind, 'confirm', '"no" matches one option only partly: confirm it')
  assert.equal((no as { input: { value: string } }).input.value, 'none')
  const none = readReply(lms, 'purple elephants')
  assert.equal(none.kind, 'choose'); assert.equal((none as { options: unknown[] }).options.length, 3, 'no match: every option offered')
  const dest = qOf('cs-migration', 'destination')
  assert.equal((readReply(dest, 'gainsight') as { input: { value: string } }).input.value, 'gainsight')
  assert.equal(readReply(dest, 'not decided').kind, 'answer')
})

test('conversation: multiple choice takes whole labels (even with "and"), splits the rest, and asks when a part is unclear', () => {
  const objs = qOf('cs-migration', 'data_objects')
  const r = readReply(objs, 'Accounts and hierarchy, contacts and health score history')
  assert.equal(r.kind, 'answer')
  assert.deepEqual((r as { input: { value: string[] } }).input.value, ['accounts', 'contacts', 'health_history'])
  const unclear = readReply(objs, 'contacts and the blue widgets')
  assert.equal(unclear.kind, 'choose')
  assert.deepEqual((unclear as { preselected: string[] }).preselected, ['contacts'], 'resolved parts are preselected')
  assert.equal((unclear as { multi: boolean }).multi, true)
  const sig = qOf('retention', 'adoption_signals')
  assert.deepEqual((readReply(sig, 'Product usage events & Support tickets') as { input: { value: string[] } }).input.value, ['usage', 'tickets'])
})

test('conversation: numbers are read deterministically; several numbers ask which; range errors come from validateAnswer', () => {
  assert.deepEqual(numbersIn('about 14%'), [14]); assert.deepEqual(numbersIn('1,200 learners'), [1200]); assert.deepEqual(numbersIn('3,5'), [3.5])
  assert.deepEqual(numbersIn('from 30 to 20 days'), [30, 20])
  const churn = qOf('retention', 'churn_rate')
  assert.deepEqual(readReply(churn, 'roughly 14 percent'), { kind: 'answer', input: { state: 'answered', value: 14 }, echo: '14' })
  assert.equal(readReply(churn, 'between 12 and 15').kind, 'choose_value')
  assert.deepEqual(readReply(churn, '140'), { kind: 'invalid', message: 'Enter 100 or less.' }, 'the same message as the form')
  assert.equal(readReply(churn, 'lots').kind, 'invalid')
})

test('conversation: dates: ISO answers; day/month order asks only when both readings are real dates', () => {
  assert.deepEqual(datesIn('2099-03-04'), ['2099-03-04']); assert.deepEqual(datesIn('2099-02-30'), [])
  assert.deepEqual(datesIn('25/12/2099'), ['2099-12-25']); assert.deepEqual(datesIn('12/25/2099'), ['2099-12-25'])
  assert.deepEqual(datesIn('04/03/2099'), ['2099-03-04', '2099-04-03']); assert.deepEqual(datesIn('05/05/2099'), ['2099-05-05'])
  const td = qOf('retention', 'target_date')
  assert.equal(readReply(td, '04/03/2099').kind, 'choose_value')
  assert.equal(readReply(td, '2000-01-01').kind, 'invalid', 'notBefore today is the same rule as the form')
  assert.equal((readReply(td, 'by 2099-06-30') as { input: { value: string } }).input.value, '2099-06-30')
})

test('conversation: commands: unknown and not applicable follow the question, back goes back, empty is refused', () => {
  const lms = qOf('education', 'lms_status')
  assert.deepEqual(readReply(lms, "I don't know"), { kind: 'answer', input: { state: 'unknown', value: null }, echo: 'Not known yet' })
  assert.equal(readReply(lms, 'not applicable').kind, 'invalid', 'allowNA is false for this question')
  assert.deepEqual(readReply(lms, 'back'), { kind: 'back' })
  assert.equal(readReply(lms, '   ').kind, 'invalid')
  assert.equal(confirmReply('Yes'), 'yes'); assert.equal(confirmReply('nope'), 'no'); assert.equal(confirmReply('skilljar'), null)
})

test('conversation: every answer it produces is one the form validator accepts (all seeded questions, typical replies)', () => {
  for (const s of QUESTION_SETS as unknown as QuestionSet[]) for (const q of s.questions) {
    const replies = q.type === 'single' || q.type === 'multi' ? (q.options ?? []).map((o) => o.label) : q.type === 'number' ? [String(q.validation?.min ?? 1)] : q.type === 'date' ? ['2099-01-15'] : ['Fictional platform']
    for (const text of replies) {
      const r = readReply(q, text)
      assert.equal(r.kind, 'answer', `${s.key}.${q.qid}: "${text}" → ${r.kind}`)
      if (r.kind === 'answer') assert.ok(validateAnswer(q, r.input).ok, `${s.key}.${q.qid} valid`)
    }
  }
})

test('conversation: the transcript is rebuilt from saved answers and follows the same branching as the form', () => {
  const s = set('education')
  const a: Answers = { lms_status: { state: 'answered', value: 'skilljar' }, skilljar_issue: { state: 'answered', value: ['completion'] }, training_today: { state: 'answered', value: ['docs'] } }
  const tr = transcript(s, a)
  assert.deepEqual(tr.map((x) => x.qid), ['lms_status', 'skilljar_issue'], 'a hidden question (training_today) is not in the transcript')
  assert.equal(tr[0].answer, 'Yes, Skilljar'); assert.equal(tr[1].answer, 'Low course completion')
  assert.equal(step(s, a, 'skilljar_issue', 'next')?.qid, 'completion_rate')
  assert.equal(progress(s, a).firstOpen, 'completion_rate')
  assert.ok(visibleQuestions(s, a).every((q) => q.qid !== 'training_today'))
})

test('conversation: objective choice from the classifier: a clear leader is confirmed, a tie is picked from, nothing is none', () => {
  assert.deepEqual(objectiveChoice([]), { kind: 'none' })
  const one = objectiveChoice([{ objectiveKey: 'reduce-churn', score: 2, matched: ['churn', 'renewal'] }, { objectiveKey: 'product-adoption', score: 1, matched: ['usage'] }])
  assert.equal(one.kind, 'confirm'); assert.equal((one as { match: { objectiveKey: string } }).match.objectiveKey, 'reduce-churn')
  const tie = objectiveChoice([{ objectiveKey: 'improve-onboarding', score: 1, matched: ['onboarding'] }, { objectiveKey: 'improve-education', score: 1, matched: ['training'] }, { objectiveKey: 'reduce-cost', score: 0, matched: [] }])
  assert.equal(tie.kind, 'choose'); assert.equal((tie as { matches: unknown[] }).matches.length, 2)
  assert.equal(matchSingle('2', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]).kind, 'answer')
})

// ---------- item 2: outcome verification (pure rules mirrored by db/portal/006)
import { achievement, outcomeHistory, outcomeReadings, outcomeTransition, type OutcomeState } from '../src/engine/outcomes'
const C = { contributor: true, reviewer: false, authored: true }, R = { contributor: false, reviewer: true, authored: false }
test('outcome verification: the state machine target_set → result_recorded → evidence_submitted → verification_pending → verified | returned', () => {
  assert.deepEqual(outcomeTransition('target_set', 'record', C), { ok: true, to: 'result_recorded' })
  assert.deepEqual(outcomeTransition('result_recorded', 'submit_evidence', C), { ok: true, to: 'evidence_submitted' })
  assert.deepEqual(outcomeTransition('evidence_submitted', 'request_verification', C), { ok: true, to: 'verification_pending' })
  assert.deepEqual(outcomeTransition('verification_pending', 'verify', R), { ok: true, to: 'verified' })
  assert.deepEqual(outcomeTransition('verification_pending', 'return', R, { reason: 'Use the audited report' }), { ok: true, to: 'returned' })
  for (const from of ['returned', 'verified', 'verification_pending'] as OutcomeState[]) assert.deepEqual(outcomeTransition(from, 'record', C), { ok: true, to: 'result_recorded' }, `revise from ${from}`)
  assert.equal((outcomeTransition('target_set', 'submit_evidence', C) as { status: number }).status, 409, 'no evidence without a result')
  assert.equal((outcomeTransition('result_recorded', 'request_verification', C) as { status: number }).status, 409, 'no verification request without evidence')
  assert.equal((outcomeTransition('evidence_submitted', 'verify', R) as { status: number }).status, 409, 'only pending results are verified')
})
test('outcome verification: only authorised reviewers verify; self-verification is denied; returning needs a reason', () => {
  assert.equal((outcomeTransition('verification_pending', 'verify', C) as { status: number }).status, 403, 'a contributor is not a reviewer')
  const self = outcomeTransition('verification_pending', 'verify', { contributor: true, reviewer: true, authored: true })
  assert.equal(self.ok, false); assert.equal((self as { status: number }).status, 403); assert.match((self as { error: string }).error, /someone else/)
  assert.equal((outcomeTransition('verification_pending', 'return', R, { reason: ' no ' }) as { status: number }).status, 422)
  assert.equal((outcomeTransition('target_set', 'record', R) as { status: number }).status, 403, 'a reviewer only does not record results')
})
test('outcome verification: achieved vs exceeded for higher-is-better and lower-is-better metrics', () => {
  assert.equal(achievement({ target: 91, actual: 91, direction: 'increase' }), 'achieved')
  assert.equal(achievement({ target: 91, actual: 93, direction: 'increase' }), 'exceeded')
  assert.equal(achievement({ target: 91, actual: 88.5, direction: 'increase' }), 'not_achieved')
  assert.equal(achievement({ target: 8, actual: 8, direction: 'decrease' }), 'achieved')
  assert.equal(achievement({ target: 8, actual: 6, direction: 'decrease' }), 'exceeded', 'lower than target is better for a decreasing metric')
  assert.equal(achievement({ target: 8, actual: 10, direction: 'decrease' }), 'not_achieved')
  assert.equal(achievement({ target: 8, actual: null, direction: 'decrease' }), 'not_measured')
})
test('outcome verification: history keeps every version with its evidence and reviews; self-reported and verified are separate readings', () => {
  const at = '2026-12-01T10:00:00.000Z'
  const versions = [
    { version: 1, kind: 'result' as const, actual: '87', source: 'tracker', created_by: 'u1', by: 'Theo', created_at: at },
    { version: 1, kind: 'evidence' as const, actual: null, source: 'screenshot', created_by: 'u1', by: 'Theo', created_at: at },
    { version: 2, kind: 'result' as const, actual: '92', source: 'report', created_by: 'u1', by: 'Theo', created_at: at }]
  const reviews = [{ version: 1, decision: 'verified' as const, reviewer: 'u2', reviewer_name: 'Avery', reason: null, at }]
  const h = outcomeHistory(versions, reviews)
  assert.deepEqual(h.map((x) => x.version), [2, 1]); assert.equal(h[1].evidence[0].source, 'screenshot'); assert.equal(h[1].reviews[0].decision, 'verified')
  const r = outcomeReadings({ target: 91, direction: 'increase', verified_version: 1 }, h)
  assert.deepEqual(r.selfReported, { version: 2, actual: 92, achievement: 'exceeded' })
  assert.deepEqual(r.verified, { version: 1, actual: 87, achievement: 'not_achieved', current: false }, 'the verified value stays the verified version, not the newer self-reported one')
  assert.equal(outcomeReadings({ target: 91, direction: 'increase', verified_version: null }, []).selfReported, null)
})

// ---------- item 4: assigned actions (demonstration routing)
import { actionMove, derivedStatus, dueDate, isOverdue, ROUTING } from '../src/engine/actions'
test('assigned actions: only the assignee moves a manual action; closed is closed; responses and corrections need a note', () => {
  const help = { kind: 'help_request' as const, status: 'open' as const, isAssignee: true }
  assert.deepEqual(actionMove(help, 'respond', 'Booked a call for Tuesday'), { ok: true, to: 'responded' })
  assert.deepEqual(actionMove(help, 'request_correction', 'Please correct the completion rate'), { ok: true, to: 'correction_requested' })
  assert.deepEqual(actionMove(help, 'complete'), { ok: true, to: 'completed' })
  assert.equal((actionMove({ ...help, isAssignee: false }, 'complete') as { status: number }).status, 403, 'not the assignee')
  assert.equal((actionMove(help, 'respond', 'ok') as { status: number }).status, 422, 'a response needs a note')
  assert.equal((actionMove({ ...help, status: 'completed' }, 'respond', 'Too late now') as { status: number }).status, 409)
  assert.equal((actionMove({ kind: 'discovery_review', status: 'open', isAssignee: true }, 'respond', 'Looks fine to me') as { status: number }).status, 409, 'only help requests take a response')
  assert.equal((actionMove({ kind: 'commercial_review', status: 'open', isAssignee: true }, 'complete') as { status: number }).status, 409, 'derived actions are not moved by hand')
})
test('assigned actions: derived status follows the subject; due dates and overdue use the demonstration offsets', () => {
  assert.equal(derivedStatus('commercial_review', 'open', { reviewed: true }), 'completed')
  assert.equal(derivedStatus('commercial_review', 'open', { stillPending: true }), 'open')
  assert.equal(derivedStatus('outcome_verification', 'open', {}), 'cancelled', 'superseded or withdrawn without a review')
  assert.equal(derivedStatus('help_request', 'responded', { reviewed: true }), 'responded', 'manual actions keep their own status')
  assert.equal(dueDate('help_request', new Date('2026-12-30T12:00:00Z')), '2027-01-01')
  assert.equal(ROUTING.outcome_verification.dueDays, 5)
  assert.equal(isOverdue('2026-12-29', 'open', new Date('2026-12-30T00:00:00Z')), true)
  assert.equal(isOverdue('2026-12-29', 'completed', new Date('2026-12-30T00:00:00Z')), false)
})

// ---------- item 3: engagement-to-outcome report (denominators)
import { chainReport } from '../src/engine/evidence'
test('evidence chain: report counts decisions for the engagement funnel and distinct journeys for outcomes', () => {
  const row = (journey_id: string, o: Partial<{ impressions: number; clicks: number; dismissals: number; completions: number; progression: string[]; measured: number; verified: number }>) => ({ journey_id, impressions: 0, clicks: 0, dismissals: 0, completions: 0, progression: [] as string[], measured: 0, verified: 0, ...o })
  const r = chainReport([row('j1', { impressions: 2, clicks: 1, measured: 2, verified: 1 }), row('j1', { impressions: 1, dismissals: 1, measured: 1 }), row('j2', { impressions: 1, completions: 1, progression: ['proposal_drafted'] }), row('j3', { measured: 5, verified: 5 })])
  assert.deepEqual(r, { eligible: 4, shown: 3, impressions: 4, interacted: 2, dismissed: 1, completed: 1, journeysShown: 2, journeysProgressed: 1, journeysMeasured: 1, journeysVerified: 1 })
  assert.equal(r.journeysVerified, 1, 'a verified outcome on a journey never shown an engagement is not counted (j3)')
  assert.deepEqual(chainReport([]), { eligible: 0, shown: 0, impressions: 0, interacted: 0, dismissed: 0, completed: 0, journeysShown: 0, journeysProgressed: 0, journeysMeasured: 0, journeysVerified: 0 })
})

// ---------- item 6: local website personalisation demo (anonymous, consent-gated)
import { CONTENT } from '../src/seed/config-data'
import { DEMO_TOPICS, FALLBACK_VARIANT, forget, pickVariant, recent, remember } from '../src/lib/demoWebsite'
test('website demo: approved variant only with consent and a known topic; generic fallback otherwise; memory is per anonymous id and forgettable', () => {
  assert.deepEqual(pickVariant(false, ['objective_migrate-platform']).variant, FALLBACK_VARIANT, 'no consent: behaviour ignored')
  assert.equal(pickVariant(true, []).variant, FALLBACK_VARIANT, 'consent but nothing seen')
  assert.equal(pickVariant(true, ['unknown_asset', 'objective_migrate-platform']).variant, 'case-migration')
  for (const t of [...DEMO_TOPICS.map((x) => x.variant), FALLBACK_VARIANT]) assert.ok(CONTENT.some((c) => c.key === t), `variant ${t} is seeded content`)
  const a = '00000000-0000-4000-8000-00000000000a', b = '00000000-0000-4000-8000-00000000000b', now = Date.now()
  remember(a, 'objective_improve-onboarding', now); remember(a, 'objective_migrate-platform', now + 1)
  assert.deepEqual(recent(a, now + 2), ['objective_migrate-platform', 'objective_improve-onboarding'], 'newest first')
  assert.deepEqual(recent(b, now + 2), [], 'another anonymous id sees nothing')
  assert.deepEqual(recent(a, now + 31 * 60 * 1000), [], 'forgotten after 30 minutes')
  forget(a); assert.deepEqual(recent(a, now + 2), [], 'withdrawal forgets the id')
  assert.deepEqual(recent(undefined), [])
})
