import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { balancedPick, composeTest, currentRound, nextRound, noticeDue, phaseOf, rankByScore, roundFor, roundToPrepare, studentOrder } from './rules'

const ist = (s: string) => new Date(`${s}:00+05:30`)

test('timetable: Sunday 7 AM to Tuesday 9 PM, class ranks Wednesday 7 AM, covering the Sunday-Saturday before', () => {
  const r = roundFor('2026-12-20')
  assert.deepEqual([r.opensAt, r.closesAt, r.resultsAt], [ist('2026-12-20T07:00'), ist('2026-12-22T21:00'), ist('2026-12-23T07:00')])
  assert.deepEqual([r.coversFrom, r.coversTo], ['2026-12-13', '2026-12-19'])
  assert.equal(nextRound(r).weekStart, '2026-12-27')
})

test('current round and phase at each boundary', () => {
  const at = (s: string) => { const r = currentRound(ist(s)); return `${r.weekStart} ${phaseOf(r, ist(s))}` }
  assert.equal(at('2026-12-20T06:59'), '2026-12-13 results')
  assert.equal(at('2026-12-20T07:00'), '2026-12-20 open')
  assert.equal(at('2026-12-21T01:00'), '2026-12-20 open') // still Sunday in UTC
  assert.equal(at('2026-12-22T20:59'), '2026-12-20 open')
  assert.equal(at('2026-12-22T21:00'), '2026-12-20 marking')
  assert.equal(at('2026-12-23T06:59'), '2026-12-20 marking')
  assert.equal(at('2026-12-23T07:00'), '2026-12-20 results')
  assert.equal(at('2026-12-26T23:59'), '2026-12-20 results')
})

test('tests are made from an hour before the opening until the deadline', () => {
  const at = (x: string) => roundToPrepare(ist(x))?.weekStart ?? null
  assert.equal(at('2026-12-20T05:59'), null)
  assert.equal(at('2026-12-20T06:05'), '2026-12-20')
  assert.equal(at('2026-12-21T12:00'), '2026-12-20')
  assert.equal(at('2026-12-22T21:00'), null)
})

test('notices: 7 AM, 4 PM and 8 PM on Sunday, Monday and Tuesday, and at no other time', () => {
  const at = (s: string) => { const n = noticeDue(ist(s)); return n && [n.kind, n.lastDay, n.lastHour] }
  assert.deepEqual(at('2026-12-20T07:01'), ['open', false, false])
  for (const t of ['20T16:01', '20T20:01', '21T07:01', '21T16:01', '21T20:01']) assert.deepEqual(at(`2026-12-${t}`), ['reminder', false, false], t)
  assert.deepEqual(at('2026-12-22T07:01'), ['reminder', true, false])
  assert.deepEqual(at('2026-12-22T16:01'), ['reminder', true, false])
  assert.deepEqual(at('2026-12-22T20:01'), ['reminder', true, true])
  for (const t of ['20T06:05', '20T06:59', '20T15:29', '21T01:00', '21T06:29', '21T23:00', '22T21:05', '23T07:01', '23T16:01', '24T07:01', '26T20:01']) assert.equal(at(`2026-12-${t}`), null, t)
})

test('the schedules in vercel.json send every notice, wherever in its hour Vercel starts a job', () => {
  const { crons } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }
  const days = (field: string) => field.split(',').flatMap(p => { const [from, to = from] = p.split('-').map(Number); return Array.from({ length: to - from + 1 }, (_, i) => from + i) })
  const jobs = crons.filter(c => c.path.startsWith('/api/cron/weekly-test')).map(c => {
    const [minute, hour, , , weekday] = c.schedule.split(' ')
    assert.match(`${minute} ${hour}`, /^\d+ \d+$/, `${c.path}: more than once a day is refused by the Hobby plan`)
    return { minute: Number(minute), hour: Number(hour), days: days(weekday) }
  })
  const round = roundFor('2026-12-20')
  // At the first and last minute of the hour (Hobby), and at the exact minute (Pro).
  for (const start of [() => 0, () => 59, (j: { minute: number }) => j.minute]) {
    const runs = jobs.flatMap(j => j.days.map(d => new Date(Date.UTC(2026, 11, 20 + d, j.hour, start(j))))).sort((a, b) => a.getTime() - b.getTime())
    const sent = new Set(runs.map(t => noticeDue(t)).filter(n => n !== null).map(n => n.at.toISOString()))
    assert.equal(sent.size, 9)
    assert.ok(runs.some(t => t >= round.closesAt && t < round.resultsAt), 'a run between the deadline and the results')
    assert.ok(runs.some(t => t >= round.resultsAt), 'a run once the results are out')
    assert.ok(runs.some(t => roundToPrepare(t)?.weekStart === round.weekStart), 'a run that makes the tests')
  }
})

test('balanced pick takes from every subject in turn', () => {
  const items = [...'AAAAAAB C'.replace(' ', '')].map((s, i) => ({ s, i }))
  assert.deepEqual(balancedPick(items, 4, x => x.s).map(x => x.s), ['A', 'B', 'C', 'A'])
  assert.equal(balancedPick(items, 99, x => x.s).length, 8)
  assert.deepEqual(balancedPick(items, 0, x => x.s), [])
})

const qs = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ subject: i % 2 ? 'Maths' : 'Science', fingerprint: `${prefix}${i}` }))
const mix = (p: Partial<Parameters<typeof composeTest>[0]>) => {
  const c = composeTest({ daily: [], bank: [], earlier: [], ...p })
  assert.equal(new Set(c.map(x => x.question.fingerprint)).size, c.length, 'no question twice')
  return ['daily', 'bank', 'earlier'].map(s => c.filter(x => x.source === s).length)
}

test('the test is 15 daily-quiz questions and 15 from the bank', () => {
  assert.deepEqual(mix({ daily: qs('d', 40), bank: qs('b', 40), earlier: [qs('p', 40)] }), [15, 15, 0])
})

test('a gap is filled from this week first, then from earlier lists in order', () => {
  assert.deepEqual(mix({ daily: qs('d', 6), bank: qs('b', 40), earlier: [qs('p', 40)] }), [6, 24, 0])
  assert.deepEqual(mix({ daily: qs('d', 20), bank: qs('b', 4), earlier: [qs('p', 40)] }), [20, 4, 6])
  assert.deepEqual(mix({ daily: qs('d', 20), bank: qs('d', 15), earlier: [qs('d', 20), qs('p', 40)] }), [20, 0, 10], 'the same question is never used twice')
  const c = composeTest({ daily: qs('d', 20), bank: [], earlier: [qs('p', 4), qs('o', 40)] })
  assert.deepEqual([c.length, c.filter(x => x.question.fingerprint.startsWith('p')).length], [30, 4])
})

test('when everything is used up the test is shorter, not cancelled', () => {
  assert.deepEqual(mix({ daily: qs('d', 5), bank: qs('b', 5), earlier: [qs('p', 8)] }), [5, 5, 8])
})

test('each student has their own fixed order of the same questions', () => {
  const q = Array.from({ length: 30 }, (_, id) => ({ id }))
  assert.deepEqual(studentOrder(q, 7), studentOrder(q, 7))
  assert.notDeepEqual(studentOrder(q, 7), studentOrder(q, 8))
  assert.deepEqual(studentOrder(q, 7).map(x => x.id).sort((a, b) => a - b), q.map(x => x.id))
})

test('equal scores share a rank and the next rank is skipped', () => {
  const r = rankByScore([{ name: 'D', score: 10 }, { name: 'C', score: 25 }, { name: 'B', score: 25 }, { name: 'A', score: 30 }])
  assert.deepEqual(r.map(x => [x.rank, x.name]), [[1, 'A'], [2, 'B'], [2, 'C'], [4, 'D']])
  assert.deepEqual(rankByScore([]), [])
})
