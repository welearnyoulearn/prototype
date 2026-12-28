// The Class Circle leaderboard against a real Postgres. Points are paid with the features' own functions, so the totals
// are checked against what the app really writes. Runs only when TEST_DATABASE_URL is a throwaway LOCAL database that
// already has the app's schema:
//   DATABASE_URL=<url> npx tsx scripts/run-migrations.ts
//   TEST_DATABASE_URL=<url> npx tsx --test lib/classLeaderboard.test.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { testDbOpts as opts, testDbUrl } from './newspaperTestDb'

let pool: Pool
let board: typeof import('./classLeaderboard')['classLeaderboard']
let ledger: typeof import('./pointsLedger')
let quiz: typeof import('./quizRewards')
let rewards: typeof import('./rewards')

before(async () => {
  if (!testDbUrl) return
  process.env.DATABASE_URL = testDbUrl
  pool = (await import('./db')).default
  board = (await import('./classLeaderboard')).classLeaderboard
  ledger = await import('./pointsLedger')
  quiz = await import('./quizRewards')
  rewards = await import('./rewards')
})
after(async () => { await pool?.end() })

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id
const school = () => id('INSERT INTO schools (name) VALUES ($1)', [`Board ${Date.now()}-${Math.random()}`])
const student = (at: number, name: string, o: { grade?: string; section?: string; status?: string } = {}) =>
  id('INSERT INTO students (school_id, name, grade, section, status) VALUES ($1, $2, $3, $4, $5)', [at, name, o.grade ?? '7', o.section ?? 'A', o.status ?? 'active'])
const pay = (who: number, at: number, points: number, ref = 1) => quiz.awardStudentPoints(pool, who, at, 'daily_quiz_done', points, 'daily_quiz_attempt', ref)
const seen = async (who: number, at: number) => (await board(who, at))!.rows.map(r => [r.rank, r.name, r.points])

test('points from every feature are added up, and a repeated award is counted once', opts, async () => {
  const s = await school(), me = await student(s, 'Me')
  await pay(me, s, 5)
  await pay(me, s, 5) // the same quiz again
  await quiz.awardStudentPoints(pool, me, s, 'doubt_proven', 5, 'student_doubt', 3)
  await ledger.awardNewsPoints(pool, me, s, 'news_answered', 2, 9)
  await ledger.awardNewsPoints(pool, me, s, 'news_answered', 2, 9) // the same newspaper again
  await rewards.awardPoints(me, s, 'task_scored_high', 4, 'exam')
  await pool.query(`INSERT INTO student_points (student_id, school_id, action_type, points, earned_at) VALUES ($1, $2, 'streak_7days', 20, NOW() - INTERVAL '2 years')`, [me, s])
  assert.deepEqual((await board(me, s))!.me, { rank: 1, points: 5 + 5 + 2 + 10 + 20 })
})

test('ordering from the store, and getting points back, never changes the total', opts, async () => {
  const s = await school(), me = await student(s, 'Me'), other = await student(s, 'Other')
  await pay(me, s, 200); await pay(other, s, 190)
  const before = await board(me, s)
  const orderId = 990_000 + me
  assert.equal((await ledger.withLedgerTransaction(pool, db => ledger.reserveOrderPoints(db, { studentId: me, schoolId: s, orderId, points: 150 }))).ok, true)
  assert.equal(await ledger.getBalance(pool, me, s), 50)
  assert.deepEqual(await board(me, s), before)
  await ledger.withLedgerTransaction(pool, db => ledger.refundOrderPoints(db, me, s, orderId))
  assert.deepEqual(await board(me, s), before)
})

test('equal points share a rank, the next rank is skipped, and students without points come last', opts, async () => {
  const s = await school()
  const [rohan, meera, aarav, diya] = [await student(s, 'Rohan'), await student(s, 'Meera'), await student(s, 'Aarav'), await student(s, 'Diya')]
  await student(s, 'Zoya')
  await pay(diya, s, 120); await pay(meera, s, 95); await pay(aarav, s, 95); await pay(rohan, s, 80)
  assert.deepEqual(await seen(meera, s), [[1, 'Diya', 120], [2, 'Aarav', 95], [2, 'Meera', 95], [4, 'Rohan', 80], [5, 'Zoya', 0]])
  assert.deepEqual((await board(meera, s))!.rows.filter(r => r.isMe).map(r => r.name), ['Meera'])
  await pay(rohan, s, 50, 2) // new points move the ranking at once
  assert.deepEqual((await seen(rohan, s))[0], [1, 'Rohan', 130])
})

test('only active students of the same school, grade and section are listed', opts, async () => {
  const s = await school(), elsewhere = await school(), me = await student(s, 'Me')
  for (const [at, name, o] of [[s, 'Other section', { section: 'B' }], [s, 'Other grade', { grade: '8' }], [s, 'Left', { status: 'inactive' }], [elsewhere, 'Other school', {}]] as const) {
    await pay(await student(at, name, o), at, 500)
  }
  assert.deepEqual(await seen(me, s), [[1, 'Me', 0]])
  assert.equal(await board(me, elsewhere), null)
})
