// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_careers npx tsx --test lib/careers/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { QUESTIONS } from './content'
import { ensureCareersSchema } from './schema'
import { saveInterests, schoolSummary, setSaved, view } from './service'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }

let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
const now = new Date('2026-12-20T10:00:00+05:30')
const school = () => insert(`INSERT INTO schools (name) VALUES ('Test school')`)
const kid = (schoolId: number, grade: string, status = 'active') =>
  insert(`INSERT INTO students (school_id, name, grade, section, status) VALUES ($1, 'Ravi', $2, 'A', $3)`, [schoolId, grade, status])

async function exam(schoolId: number, studentId: number, marks: [string, number | null, number][], opt: { status?: string; releasedAt?: Date; cancelled?: boolean } = {}) {
  // One Class 10-A per school: the real schema keeps (school, grade, section) unique.
  const existing = await pool.query<{ id: number }>(`SELECT id FROM classes WHERE school_id = $1 AND grade = '10' AND section = 'A'`, [schoolId])
  const classId = existing.rows[0]?.id ?? await insert(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '10', 'A')`, [schoolId])
  const examId = await insert(`INSERT INTO exam_records (school_id, class_id, exam_name, status, released_at, cancelled_at) VALUES ($1, $2, 'Unit test', $3, $4, $5)`,
    [schoolId, classId, opt.status ?? 'released', opt.releasedAt ?? new Date('2026-11-01T10:00:00Z'), opt.cancelled ? new Date() : null])
  for (const [subject, obtained, max] of marks) {
    await pool.query(`INSERT INTO exam_subjects (exam_id, school_id, subject_name, max_marks) VALUES ($1, $2, $3, $4)`, [examId, schoolId, subject, max])
    await pool.query(`INSERT INTO exam_marks (exam_id, school_id, student_id, subject_name, marks_obtained) VALUES ($1, $2, $3, $4, $5)`, [examId, schoolId, studentId, subject, obtained])
  }
}

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 5 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS classes (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, grade VARCHAR(20), section VARCHAR(10));
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255),
      grade VARCHAR(20), section VARCHAR(10), status VARCHAR(20) NOT NULL DEFAULT 'active');
    CREATE TABLE IF NOT EXISTS exam_records (id SERIAL PRIMARY KEY, school_id INTEGER, class_id INTEGER, exam_name VARCHAR(200), status VARCHAR(20),
      released_at TIMESTAMPTZ, cancelled_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS exam_subjects (id SERIAL PRIMARY KEY, exam_id INTEGER, school_id INTEGER, subject_name VARCHAR(100), max_marks INTEGER);
    CREATE TABLE IF NOT EXISTS exam_marks (id SERIAL PRIMARY KEY, exam_id INTEGER, school_id INTEGER, student_id INTEGER, subject_name VARCHAR(100),
      marks_obtained NUMERIC(5,2), is_absent BOOLEAN NOT NULL DEFAULT FALSE);
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureCareersSchema(pool)
  await ensureCareersSchema(pool) // safe to run twice
})
after(async () => { await pool?.end() })

test('the feature is seeded off for every plan', opts, async () => {
  const { rows } = await pool.query(`SELECT enabled FROM plan_features WHERE feature_key = 'careers'`)
  assert.deepEqual(rows.map(r => r.enabled), [false, false, false])
})

test('answers and saved careers round-trip, and change when the student comes back', opts, async () => {
  const schoolId = await school(); const studentId = await kid(schoolId, '8'); const c = { studentId, schoolId }
  assert.deepEqual(await saveInterests(pool, c, { q3: 2, q9: 2, q1: 1, bogus: 2 }), ['create'])
  await setSaved(pool, c, 'designer', true); await setSaved(pool, c, 'designer', true); await setSaved(pool, c, 'lawyer', true)
  await setSaved(pool, c, 'lawyer', false)
  let v = (await view(pool, c, now))!
  assert.equal(v.inCareerClass, true); assert.equal(v.showsStreams, false); assert.equal(v.completed, false)
  assert.deepEqual(v.topAreas, ['create']); assert.deepEqual(v.saved, ['designer']); assert.deepEqual(v.answers, { q3: 2, q9: 2, q1: 1 })
  assert.deepEqual(v.streams, [])
  await saveInterests(pool, c, Object.fromEntries(QUESTIONS.map(q => [q.id, q.area === 'help' ? 2 : 0])))
  v = (await view(pool, c, now))!
  assert.equal(v.completed, true); assert.deepEqual(v.topAreas, ['help'])
})

test('Class 10 streams use released, recent, not cancelled marks only', opts, async () => {
  const schoolId = await school(); const studentId = await kid(schoolId, '10'); const c = { studentId, schoolId }
  await exam(schoolId, studentId, [['Mathematics', 45, 50], ['Physical Science', 40, 50], ['Biological Science', 5, 50]])
  await exam(schoolId, studentId, [['Mathematics', 5, 50]], { status: 'teacher_reviewed' })
  await exam(schoolId, studentId, [['Mathematics', 5, 50]], { cancelled: true })
  await exam(schoolId, studentId, [['Mathematics', 5, 50]], { releasedAt: new Date('2024-01-01T00:00:00Z') })
  await saveInterests(pool, c, { q1: 2, q7: 2 })
  const v = (await view(pool, c, now))!
  assert.equal(v.showsStreams, true)
  assert.deepEqual(v.averages.find(a => a.group === 'maths'), { group: 'maths', pct: 90, papers: 1 })
  assert.equal(v.streams[0].key, 'mpc')
  assert.ok(v.streams.find(s => s.key === 'bipc')!.reasons.some(r => r.includes('lower now')))
})

test('one school cannot touch another school’s student, and left students are not shown', opts, async () => {
  const a = await school(); const b = await school(); const studentId = await kid(a, '9')
  await saveInterests(pool, { studentId, schoolId: a }, { q1: 2 })
  await saveInterests(pool, { studentId, schoolId: b }, { q3: 2 })
  await setSaved(pool, { studentId, schoolId: b }, 'designer', true)
  const v = (await view(pool, { studentId, schoolId: a }, now))!
  assert.deepEqual(v.topAreas, ['build']); assert.deepEqual(v.saved, [])
  assert.equal(await view(pool, { studentId, schoolId: b }, now), null)
  const gone = await kid(a, '9', 'passout')
  assert.equal(await view(pool, { studentId: gone, schoolId: a }, now), null)
})

test('the school sees counts by class for Class 8 to 10 only', opts, async () => {
  const schoolId = await school()
  const all2 = (area: string) => Object.fromEntries(QUESTIONS.map(q => [q.id, q.area === area ? 2 : 0]))
  for (const [grade, area] of [['9', 'build'], ['9', 'build'], ['9', 'help'], ['7', 'build']] as const) {
    await saveInterests(pool, { studentId: await kid(schoolId, grade), schoolId }, all2(area))
  }
  await kid(schoolId, '9') // not done yet
  await saveInterests(pool, { studentId: await kid(schoolId, '10'), schoolId }, { q1: 2 }) // started, not finished
  const s = await schoolSummary(pool, schoolId)
  assert.deepEqual(s.map(g => g.grade), ['9', '10'])
  assert.equal(s[0].students, 4); assert.equal(s[0].done, 3); assert.equal(s[0].areas.build, 2); assert.equal(s[0].areas.help, 1)
  assert.equal(s[1].done, 0); assert.equal(s[1].areas.build, 0)
})
