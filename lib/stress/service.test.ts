// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_stress npx tsx --test lib/stress/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { ensureStressSchema } from './schema'
import { parentView, purgeOld, recordTool, saveCheck, studentView } from './service'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }

let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
const at = (day: string, hh = '10') => new Date(`${day}T${hh}:00:00+05:30`)
const HIGH = [4, 3, 3, 3, 3]
const CALM = [1, 0, 1, 0, 1]

async function family() {
  const schoolId = await insert(`INSERT INTO schools (name) VALUES ('Test school')`)
  const studentId = await insert(`INSERT INTO students (school_id, name) VALUES ($1, 'Asha Rao')`, [schoolId])
  const parentId = await insert(`INSERT INTO parents (school_id, name) VALUES ($1, 'Parent')`, [schoolId])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [studentId, parentId])
  return { parentId, child: { studentId, schoolId } }
}
const alerts = async (schoolId: number) => (await pool.query<{ recipient_parent_id: number; title: string; message: string }>(
  `SELECT recipient_parent_id, title, message FROM notifications WHERE school_id = $1 AND type = 'stress_alert' ORDER BY id`, [schoolId])).rows

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 5 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS parents (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS student_parents (student_id INTEGER REFERENCES students(id) ON DELETE CASCADE, parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, school_id INTEGER, recipient_parent_id INTEGER, type VARCHAR(50),
      title VARCHAR(200), message TEXT, data JSONB);
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureStressSchema(pool)
  await ensureStressSchema(pool) // safe to run twice
})
after(async () => { await pool?.end() })

test('the feature is seeded off at every tier', opts, async () => {
  const { rows } = await pool.query(`SELECT tier, enabled FROM plan_features WHERE feature_key = 'stress-helper' ORDER BY tier`)
  assert.deepEqual(rows, [{ tier: 'basic', enabled: false }, { tier: 'premium', enabled: false }, { tier: 'standard', enabled: false }])
})

test('a second check the same day replaces the first', opts, async () => {
  const { child } = await family()
  await saveCheck(pool, child, HIGH, ['exams'], at('2026-12-10', '08'))
  const saved = await saveCheck(pool, child, CALM, [], at('2026-12-10', '20'))
  assert.equal(saved.level, 'low')
  const view = await studentView(pool, child, at('2026-12-10', '21'))
  assert.deepEqual(view.today?.answers, CALM)
  assert.equal(view.week.length, 1)
})

test('parents see levels only, never answers or causes', opts, async () => {
  const { child } = await family()
  await saveCheck(pool, child, HIGH, ['home', 'friends'], at('2026-12-10'))
  await saveCheck(pool, child, [2, 2, 2, 2, 1], [], at('2026-12-11'))
  const view = await parentView(pool, child, at('2026-12-11', '22'))
  assert.deepEqual(view.days, [{ day: '2026-12-10', level: 'high' }, { day: '2026-12-11', level: 'medium' }])
  assert.equal(JSON.stringify(view).includes('home'), false)
  assert.equal('answers' in view, false)
})

test('three very stressed days in a week alert the parent once', opts, async () => {
  const { parentId, child } = await family()
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-01'))).parentAlerted, false)
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-03'))).parentAlerted, false)
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-05'))).parentAlerted, true)
  // A fourth very stressed day in the same week sends nothing more.
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-06'))).parentAlerted, false)
  const sent = await alerts(child.schoolId)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].recipient_parent_id, parentId)
  assert.match(sent[0].message, /3 of the last 7 days/)
  assert.equal((await parentView(pool, child, at('2026-12-06'))).lastAlertDay, '2026-12-05')
  // A week later, a new run of very stressed days alerts again.
  await saveCheck(pool, child, HIGH, [], at('2026-12-12'))
  await saveCheck(pool, child, HIGH, [], at('2026-12-13'))
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-14'))).parentAlerted, true)
  assert.equal((await alerts(child.schoolId)).length, 2)
})

test('very stressed days spread over more than a week do not alert', opts, async () => {
  const { child } = await family()
  await saveCheck(pool, child, HIGH, [], at('2026-12-01'))
  await saveCheck(pool, child, HIGH, [], at('2026-12-05'))
  assert.equal((await saveCheck(pool, child, HIGH, [], at('2026-12-09'))).parentAlerted, false)
  assert.equal((await alerts(child.schoolId)).length, 0)
})

test('two checks at once send one alert', opts, async () => {
  const { child } = await family()
  await saveCheck(pool, child, HIGH, [], at('2026-12-01'))
  await saveCheck(pool, child, HIGH, [], at('2026-12-02'))
  const both = await Promise.all([saveCheck(pool, child, HIGH, [], at('2026-12-03', '09')), saveCheck(pool, child, HIGH, [], at('2026-12-03', '10'))])
  assert.equal(both.filter(b => b.parentAlerted).length, 1)
  assert.equal((await alerts(child.schoolId)).length, 1)
})

test('another school cannot read a child', opts, async () => {
  const { child } = await family()
  const other = await family()
  await saveCheck(pool, child, HIGH, [], at('2026-12-10'))
  const view = await parentView(pool, { studentId: child.studentId, schoolId: other.child.schoolId }, at('2026-12-10'))
  assert.equal(view.checks, 0)
  await assert.rejects(saveCheck(pool, { studentId: child.studentId, schoolId: other.child.schoolId }, HIGH, [], at('2026-12-11')))
})

test('tool uses are counted and old checks are deleted', opts, async () => {
  const { child } = await family()
  await recordTool(pool, child, 'breathing', at('2026-09-01'))
  await recordTool(pool, child, 'breathing', at('2026-09-01'))
  const { rows: [use] } = await pool.query(`SELECT uses FROM student_stress_tool_uses WHERE student_id = $1`, [child.studentId])
  assert.equal(use.uses, 2)
  await saveCheck(pool, child, CALM, [], at('2026-09-01'))
  await purgeOld(pool, at('2026-12-27'))
  const { rows } = await pool.query(`SELECT 1 FROM student_stress_checks WHERE student_id = $1`, [child.studentId])
  assert.equal(rows.length, 0)
})
