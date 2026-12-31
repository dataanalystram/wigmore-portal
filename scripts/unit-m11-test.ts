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
