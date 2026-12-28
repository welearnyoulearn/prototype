// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_st npx tsx --test lib/screenTime/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { ensureScreenTimeSchema } from './schema'
import { getSettings, getStatus, history, purgeOld, recordUse, saveSettings } from './service'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }

let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id

async function family() {
  const schoolId = await insert(`INSERT INTO schools (name) VALUES ('Test school')`)
  const studentId = await insert(`INSERT INTO students (school_id, name) VALUES ($1, 'Child')`, [schoolId])
  const parentId = await insert(`INSERT INTO parents (school_id, name) VALUES ($1, 'Parent')`, [schoolId])
  return { parentId, child: { studentId, schoolId } }
}

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 5 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS parents (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureScreenTimeSchema(pool)
  await ensureScreenTimeSchema(pool) // safe to run twice
})
after(async () => { await pool?.end() })

test('the feature is seeded off for every plan', opts, async () => {
  const { rows } = await pool.query(`SELECT enabled FROM plan_features WHERE feature_key = 'screen-time'`)
  assert.deepEqual(rows.map(r => r.enabled), [false, false, false])
})

test('no settings means no limit and evening eye protection', opts, async () => {
  const { child } = await family()
  assert.deepEqual(await getSettings(pool, child), { limitMinutes: null, eyeMode: 'evening', updatedAt: null })
  const s = await getStatus(pool, child, true)
  assert.deepEqual([s.limitMinutes, s.locked, s.usedSeconds], [null, false, 0])
})

test('a parent sets a limit; use adds up and stops at the limit', opts, async () => {
  const { parentId, child } = await family()
  await saveSettings(pool, parentId, child, { limitMinutes: 30, eyeMode: 'always' })
  const t0 = new Date('2026-12-25T04:00:00Z')
  let s = await recordUse(pool, child, 60, t0)
  assert.equal(s.usedSeconds, 60)
  // 29 more minutes of one-minute reports
  for (let i = 1; i <= 29; i++) s = await recordUse(pool, child, 60, new Date(t0.getTime() + i * 60_000))
  assert.deepEqual([s.usedSeconds, s.locked, s.eyeProtection], [1800, true, true])
  s = await recordUse(pool, child, 60, new Date(t0.getTime() + 31 * 60_000))
  assert.equal(s.usedSeconds, 1800)
  // The next India-time day starts from zero.
  const tomorrow = await getStatus(pool, child, true, new Date('2026-12-25T19:00:00Z'))
  assert.deepEqual([tomorrow.usedSeconds, tomorrow.locked], [0, false])
})

test('two tabs reporting at the same moment count the minute once', opts, async () => {
  const { child } = await family()
  const t0 = new Date('2026-12-24T04:00:00Z')
  await recordUse(pool, child, 60, t0)
  const t1 = new Date(t0.getTime() + 60_000)
  const both = await Promise.all([recordUse(pool, child, 60, t1), recordUse(pool, child, 60, t1)])
  assert.equal(Math.max(...both.map(s => s.usedSeconds)), 120)
})

test('reports sent on each refresh (every 50 seconds) all count', opts, async () => {
  const { child } = await family()
  const t0 = new Date('2026-12-24T05:00:00Z')
  let s = await recordUse(pool, child, 50, t0)
  for (let i = 1; i <= 2; i++) s = await recordUse(pool, child, 50, new Date(t0.getTime() + i * 50_000))
  assert.equal(s.usedSeconds, 150)
})

test('turning the feature off shows no limit and no use', opts, async () => {
  const { parentId, child } = await family()
  await saveSettings(pool, parentId, child, { limitMinutes: 15, eyeMode: 'always' })
  const s = await getStatus(pool, child, false)
  assert.deepEqual([s.enabled, s.locked, s.limitMinutes, s.eyeProtection], [false, false, null, false])
})

test('history fills empty days and old days are purged', opts, async () => {
  const { child } = await family()
  const now = new Date('2026-12-25T06:00:00Z')
  await recordUse(pool, child, 90, now)
  await pool.query(`INSERT INTO student_screen_time_days (student_id, school_id, day, seconds) VALUES ($1, $2, '2026-12-23', 600), ($1, $2, '2026-09-01', 50)`,
    [child.studentId, child.schoolId])
  const week = await history(pool, child, 7, now)
  assert.equal(week.length, 7)
  assert.deepEqual(week.slice(-3), [{ day: '2026-12-23', seconds: 600 }, { day: '2026-12-24', seconds: 0 }, { day: '2026-12-25', seconds: 90 }])
  assert.ok(await purgeOld(pool, now) >= 1)
  const { rows } = await pool.query(`SELECT 1 FROM student_screen_time_days WHERE student_id = $1 AND day = '2026-09-01'`, [child.studentId])
  assert.equal(rows.length, 0)
})
