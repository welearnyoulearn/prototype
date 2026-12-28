import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CAREERS, QUESTIONS, STREAMS } from './content'
import {
  careersFor, cleanAnswers, isCareerGrade, isComplete, showsStreams, streamOptions, subjectAverages, subjectGroups, topAreas,
  type Answers,
} from './rules'

test('only Class 8 to 10 see careers, and only 9 and 10 see streams', () => {
  assert.deepEqual(['7', '8', 'Class 9', '10', 'UKG', ''].map(isCareerGrade), [false, true, true, true, false, false])
  assert.deepEqual(['8', '9', '10'].map(showsStreams), [false, true, true])
})

test('answers are cleaned and an area needs an "I like this" to count', () => {
  const a = cleanAnswers({ q1: 2, q7: 2, q2: 1, q8: 1, q3: 9, bogus: 2 })
  assert.deepEqual(a, { q1: 2, q7: 2, q2: 1, q8: 1 })
  assert.equal(isComplete(a), false)
  assert.deepEqual(topAreas(a), ['build'])
  assert.deepEqual(topAreas({ q2: 1, q8: 1, q4: 1 }), [])
})

test('top areas keep ties and stop at three', () => {
  const all: Answers = Object.fromEntries(QUESTIONS.map(q => [q.id, 2]))
  assert.equal(isComplete(all), true)
  assert.equal(topAreas(all).length, 3)
  assert.deepEqual(topAreas({ q3: 2, q9: 2, q4: 2, q10: 1, q5: 2 }), ['create', 'help'])
  assert.deepEqual(topAreas({ q3: 2, q4: 2, q5: 2, q6: 2 }), ['create', 'help', 'lead'])
})

test('exam subjects map to stream subjects', () => {
  assert.deepEqual(subjectGroups('Mathematics'), ['maths'])
  assert.deepEqual(subjectGroups('Physical Science'), ['physics'])
  assert.deepEqual(subjectGroups('Biological Science'), ['biology'])
  assert.deepEqual(subjectGroups('Science'), ['physics', 'biology'])
  assert.deepEqual(subjectGroups('Social Studies'), ['social'])
  assert.deepEqual(subjectGroups('Telugu'), ['language'])
  assert.deepEqual(subjectGroups('Drawing'), [])
})

test('averages skip absent and unmarked papers', () => {
  const avg = subjectAverages([
    { subject: 'Maths', obtained: 80, max: 100, absent: false },
    { subject: 'Maths', obtained: 30, max: 50, absent: false },
    { subject: 'Maths', obtained: null, max: 100, absent: false },
    { subject: 'Physics', obtained: 0, max: 100, absent: true },
  ])
  assert.deepEqual(avg, [{ group: 'maths', pct: 70, papers: 2 }])
})

test('streams are all shown, ordered by marks and interests, with plain reasons', () => {
  const opts = streamOptions([{ group: 'biology', pct: 88, papers: 3 }, { group: 'physics', pct: 76, papers: 3 }, { group: 'maths', pct: 42, papers: 3 }], ['help'])
  assert.equal(opts.length, STREAMS.length)
  assert.equal(opts[0].stream.key, 'bipc')
  assert.ok(opts[0].reasons.includes('Your marks are strong in its main subjects.'))
  assert.ok(opts.find(o => o.stream.key === 'mec')!.reasons[0].includes('lower now'))
  for (const o of opts) for (const r of o.reasons) assert.doesNotMatch(r, /should/i)
})

test('careers follow interests, and every card has a source', () => {
  assert.equal(careersFor(['create'])[0].career.key, 'designer')
  assert.equal(careersFor([]).length, CAREERS.length)
  for (const c of CAREERS) {
    assert.match(c.source.url, /^https:\/\//)
    for (const e of c.exams) assert.match(e.source.url, /^https:\/\//)
    for (const s of c.streams) assert.ok(STREAMS.some(st => st.key === s), `${c.key} → ${s}`)
  }
})
