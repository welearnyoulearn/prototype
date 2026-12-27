// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_mood npx tsx --test lib/mood/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { ensureMoodSchema } from './schema'
import { getResponder, markHandled, parentView, purgeOld, responderEmail, saveCheckin, saveResponder, schoolAlerts, today } from './service'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }

let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
const at = (day: string, hh = '10') => new Date(`${day}T${hh}:00:00+05:30`)

async function family() {
  const schoolId = await insert(`INSERT INTO schools (name) VALUES ('Test school')`)
  const teacherId = await insert(`INSERT INTO teachers (school_id, name) VALUES ($1, 'Class teacher')`, [schoolId])
  await insert(`INSERT INTO classes (school_id, grade, section, class_teacher_id) VALUES ($1, '7', 'A', $2)`, [schoolId, teacherId])
  const studentId = await insert(`INSERT INTO students (school_id, name, grade, section) VALUES ($1, 'Asha Rao', '7', 'A')`, [schoolId])
  const parentId = await insert(`INSERT INTO parents (school_id, name) VALUES ($1, 'Parent')`, [schoolId])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [studentId, parentId])
  return { parentId, teacherId, child: { studentId, schoolId } }
}
const notices = async (schoolId: number) => (await pool.query<{ recipient_parent_id: number | null; recipient_teacher_id: number | null;
  recipient_school_id: number | null; title: string; message: string }>(
  `SELECT recipient_parent_id, recipient_teacher_id, recipient_school_id, title, message FROM notifications WHERE school_id = $1 ORDER BY id`, [schoolId])).rows

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 5 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS teachers (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS classes (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, grade VARCHAR(20),
      section VARCHAR(10), class_teacher_id INTEGER REFERENCES teachers(id), deleted_at TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255),
      grade VARCHAR(20), section VARCHAR(10));
    CREATE TABLE IF NOT EXISTS parents (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS student_parents (student_id INTEGER REFERENCES students(id) ON DELETE CASCADE, parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, school_id INTEGER, recipient_teacher_id INTEGER, recipient_parent_id INTEGER,
      recipient_school_id INTEGER, recipient_student_id INTEGER, type VARCHAR(50), title VARCHAR(200), message TEXT);
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureMoodSchema(pool)
  await ensureMoodSchema(pool) // safe to run twice
})
after(async () => { await pool?.end() })

test('the feature is seeded off for every plan', opts, async () => {
  const { rows } = await pool.query(`SELECT enabled FROM plan_features WHERE feature_key = 'mood-checkin'`)
  assert.deepEqual(rows.map(r => r.enabled), [false, false, false])
})

test('an ordinary answer is saved once a day and raises no alert', opts, async () => {
  const { child } = await family()
  assert.equal((await today(pool, child, at('2026-12-20'))).answered, false)
  const r = await saveCheckin(pool, child, { mood: 'okay', reason: null, wantsTalk: null }, at('2026-12-20'))
  assert.equal(r.alert, null)
  await saveCheckin(pool, child, { mood: 'great', reason: null, wantsTalk: null }, at('2026-12-20', '18'))
  const t = await today(pool, child, at('2026-12-20', '19'))
  assert.equal(t.mood, 'great')
  assert.equal((await notices(child.schoolId)).length, 0)
})

test('very low alerts the parent, the class teacher and the school once; asking to talk tells the school again', opts, async () => {
  const { parentId, teacherId, child } = await family()
  const first = await saveCheckin(pool, child, { mood: 'very_low', reason: 'home', wantsTalk: null }, at('2026-12-21'))
  assert.equal(first.alert, 'very_low')
  assert.equal(first.alertIsNew, true)
  let n = await notices(child.schoolId)
  assert.equal(n.length, 3)
  assert.equal(n[0].recipient_parent_id, parentId)
  assert.match(n[0].message, /14416/)
  assert.doesNotMatch(n[0].message, /home/) // the reason stays with the child
  assert.equal(n[1].recipient_teacher_id, teacherId)
  assert.match(n[1].message, /Class 7-A/)
  assert.equal(n[2].recipient_school_id, child.schoolId)

  const again = await saveCheckin(pool, child, { mood: 'very_low', reason: 'home', wantsTalk: true }, at('2026-12-21', '11'))
  assert.equal(again.alertIsNew, false)
  assert.equal(again.talkIsNew, true)
  n = await notices(child.schoolId)
  assert.equal(n.length, 5) // teacher and school only, not the parent again
  assert.match(n[4].title, /asked to talk/)

  const repeat = await saveCheckin(pool, child, { mood: 'very_low', reason: 'home', wantsTalk: true }, at('2026-12-21', '12'))
  assert.equal(repeat.talkIsNew, false)
  assert.equal((await notices(child.schoolId)).length, 5)
})

test('worried three days running alerts; the parent sees counts, not days', opts, async () => {
  const { child } = await family()
  for (const day of ['2026-12-22', '2026-12-23']) await saveCheckin(pool, child, { mood: 'worried', reason: 'studies', wantsTalk: null }, at(day))
  assert.equal((await notices(child.schoolId)).length, 0)
  const third = await saveCheckin(pool, child, { mood: 'worried', reason: 'studies', wantsTalk: null }, at('2026-12-24'))
  assert.equal(third.alert, 'worried_streak')
  await saveCheckin(pool, child, { mood: 'okay', reason: null, wantsTalk: null }, at('2026-12-25'))
  const view = await parentView(pool, child, at('2026-12-25'))
  assert.equal(view.week.answered, 4)
  assert.equal(view.week.counts.worried, 3)
  assert.equal(view.alerts.length, 1)
  assert.equal(JSON.stringify(view).includes('2026-12-22'), false) // no daily answers
})

test('the school names a responder, sees alerts, and marks them handled', opts, async () => {
  const { child } = await family()
  assert.equal(await getResponder(pool, child.schoolId), null)
  await saveResponder(pool, child.schoolId, 7, { name: 'Ms Latha (counsellor)', email: 'latha@example.test', phone: null })
  assert.equal((await getResponder(pool, child.schoolId))?.name, 'Ms Latha (counsellor)')
  await saveCheckin(pool, child, { mood: 'very_low', reason: null, wantsTalk: true }, at('2026-12-26'))
  const mail = await responderEmail(pool, child, 'very_low', true)
  assert.equal(mail?.to, 'latha@example.test')
  assert.match(mail!.text, /Asha Rao \(Class 7-A\)/)
  const [a] = await schoolAlerts(pool, child.schoolId, at('2026-12-26'))
  assert.equal(a.wantsTalk, true)
  assert.equal(a.handledAt, null)
  assert.equal(await markHandled(pool, child.schoolId + 999, a.id, 7, null), false) // never another school's
  assert.equal(await markHandled(pool, child.schoolId, a.id, 7, 'Spoke with her at lunch'), true)
  assert.equal(await markHandled(pool, child.schoolId, a.id, 7, null), false)
  assert.equal((await schoolAlerts(pool, child.schoolId, at('2026-12-26')))[0].handledNote, 'Spoke with her at lunch')
})

test('old check-ins and alerts are removed', opts, async () => {
  const { child } = await family()
  await saveCheckin(pool, child, { mood: 'very_low', reason: null, wantsTalk: null }, at('2025-10-01'))
  await saveCheckin(pool, child, { mood: 'okay', reason: null, wantsTalk: null }, at('2026-12-01'))
  await purgeOld(pool, at('2026-12-26'))
  const { rows } = await pool.query(`SELECT day FROM student_mood_checkins WHERE student_id = $1`, [child.studentId])
  assert.equal(rows.length, 1)
  const { rows: alerts } = await pool.query(`SELECT 1 FROM student_mood_alerts WHERE student_id = $1`, [child.studentId])
  assert.equal(alerts.length, 0)
})
