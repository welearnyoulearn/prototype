// End to end: Stress helper (#665) through the student and parent APIs, with real logins and no browser.
//
//   student opens Stress helper → answers badly (rejected) → saves a very stressed check after two very stressed
//   days → gets breathing first → the parent sees a level per day and one alert, never the answers → a second
//   check sends no second alert → a parent of another school can't see the child → the school switches it off.
//
// It seeds its own school and users straight into the database, so it only runs against a throwaway LOCAL
// database and refuses anything else:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/stress-helper.spec.ts
// The app under test must use the same database.
import { test, expect, request as pwRequest, type APIRequestContext } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const ids = { school: 0, otherSchool: 0, student: 0, parent: 0 }
const who = { roll: `e2e-stress-${RUN}`, parent: `e2e-stress-parent-${RUN}@test.invalid`, other: `e2e-stress-other-${RUN}@test.invalid` }
const VERY_STRESSED = [4, 3, 3, 3, 4]
let pool: Pool
let student: APIRequestContext
let parent: APIRequestContext

const istDay = (offsetDays = 0) => new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10)
const alerts = async () => (await pool.query<{ recipient_parent_id: number; message: string }>(
  `SELECT recipient_parent_id, message FROM notifications WHERE type = 'stress_alert' AND school_id = $1`, [ids.school])).rows

async function signIn(baseURL: string, url: string, data: Record<string, string>) {
  const ctx = await pwRequest.newContext({ baseURL })
  const res = await ctx.post(url, { data })
  expect(res.status(), `${url} → ${await res.text()}`).toBe(200)
  return ctx
}

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  for (const key of ['school', 'otherSchool'] as const) {
    ids[key] = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Stress ${key} ${RUN}`])).rows[0].id
    await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [ids[key]])
    for (const f of ['student-portal', 'parent-portal', 'stress-helper']) {
      await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [ids[key], f])
    }
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '9', 'A')`, [ids.school])
  ids.student = (await pool.query<{ id: number }>(
    `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, 'Kiran Test', '9', 'A', $2, 7, $3, TRUE, '2011-05-01', 'active') RETURNING id`, [ids.school, who.roll, hash])).rows[0].id
  ids.parent = (await pool.query<{ id: number }>(
    `INSERT INTO parents (school_id, name, email, phone, password_hash, password_changed, date_of_birth) VALUES ($1, 'Parent Test', $2, $3, $4, TRUE, '1985-03-01') RETURNING id`,
    [ids.school, who.parent, `8${RUN.padStart(9, '0')}`, hash])).rows[0].id
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [ids.student, ids.parent])
  await pool.query(
    `INSERT INTO parents (school_id, name, email, phone, password_hash, password_changed, date_of_birth) VALUES ($1, 'Other Parent', $2, $3, $4, TRUE, '1985-03-01')`,
    [ids.otherSchool, who.other, `7${RUN.padStart(9, '0')}`, hash])
  // Two very stressed days already this week, as if the child had used it on Monday and Tuesday.
  for (const day of [istDay(-2), istDay(-1)]) {
    await pool.query(
      `INSERT INTO student_stress_checks (student_id, school_id, day, answers, score, level) VALUES ($1, $2, $3::date, '{4,3,3,3,4}', 17, 'high')`,
      [ids.student, ids.school, day])
  }
})

test.afterAll(async () => {
  await student?.dispose(); await parent?.dispose()
  await pool?.end()
})

test('student saves a very stressed check and gets calming tools', async ({ baseURL }) => {
  student = await signIn(baseURL!, '/api/student/auth/login', { rollNumber: who.roll, password: PASSWORD })
  const first = await (await student.get('/api/student/stress')).json()
  expect(first).toMatchObject({ enabled: true, today: null })
  expect(first.week).toHaveLength(2)

  expect((await student.post('/api/student/stress', { data: { answers: [1, 2, 3], causes: [] } })).status()).toBe(400)
  expect((await student.post('/api/student/stress', { data: { answers: [0, 0, 0, 0, 9], causes: [] } })).status()).toBe(400)
  expect((await student.post('/api/student/stress', { data: { answers: VERY_STRESSED, causes: ['made-up'] } })).status()).toBe(400)

  const saved = await student.post('/api/student/stress', { data: { answers: VERY_STRESSED, causes: ['exams', 'sleep'] } })
  expect(saved.status()).toBe(200)
  const body = await saved.json()
  expect(body).toMatchObject({ level: 'high', label: 'Very stressed', score: 17 })
  expect(body.tools).toEqual(['breathing', 'exam_tips', 'sleep_tips', 'grounding'])
  expect(body).not.toHaveProperty('parentAlerted')

  const after = await (await student.get('/api/student/stress')).json()
  expect(after.today).toMatchObject({ answers: VERY_STRESSED, causes: ['exams', 'sleep'] })
  expect(after.week).toHaveLength(3)

  expect((await student.post('/api/student/stress/tool', { data: { tool: 'breathing' } })).status()).toBe(200)
  expect((await student.post('/api/student/stress/tool', { data: { tool: 'nap' } })).status()).toBe(400)
  const { rows: [use] } = await pool.query(`SELECT uses FROM student_stress_tool_uses WHERE student_id = $1 AND tool = 'breathing'`, [ids.student])
  expect(use.uses).toBe(1)
})

test('the parent gets one alert and sees levels only', async ({ baseURL }) => {
  const sent = await alerts()
  expect(sent).toHaveLength(1)
  expect(sent[0].recipient_parent_id).toBe(ids.parent)
  expect(sent[0].message).toContain('3 of the last 7 days')

  parent = await signIn(baseURL!, '/api/parent/auth/login', { identifier: who.parent, password: PASSWORD })
  const res = await parent.get(`/api/parent/stress?student_id=${ids.student}`)
  expect(res.status()).toBe(200)
  const view = await res.json()
  expect(view).toMatchObject({ enabled: true, bookingEnabled: false, checks: 3, counts: { high: 3, medium: 0, low: 0 }, lastAlertDay: istDay() })
  const text = JSON.stringify(view)
  expect(text).not.toContain('exams')
  expect(text).not.toContain('answers')
  expect((await parent.get('/api/parent/stress?student_id=abc')).status()).toBe(400)

  // Checking again the same day replaces the check and sends nothing more.
  expect((await student.post('/api/student/stress', { data: { answers: VERY_STRESSED, causes: [] } })).status()).toBe(200)
  expect(await alerts()).toHaveLength(1)
})

test('a parent of another school cannot see the child', async ({ baseURL }) => {
  const other = await signIn(baseURL!, '/api/parent/auth/login', { identifier: who.other, password: PASSWORD })
  expect((await other.get(`/api/parent/stress?student_id=${ids.student}`)).status()).toBe(404)
  await other.dispose()
  expect((await (await pwRequest.newContext({ baseURL })).get('/api/student/stress')).status()).toBe(401)
})

test('when the school switches it off, nothing can be saved', async () => {
  await pool.query(`UPDATE school_feature_overrides SET enabled = FALSE WHERE school_id = $1 AND feature_key = 'stress-helper'`, [ids.school])
  // The proxy caches feature lookups briefly, so allow a moment for the change to take effect.
  await expect.poll(async () => (await student.post('/api/student/stress', { data: { answers: VERY_STRESSED, causes: [] } })).status(), { timeout: 60_000 }).toBe(403)
  const off = await student.get('/api/student/stress')
  expect([200, 403]).toContain(off.status())
  if (off.status() === 200) expect(await off.json()).toEqual({ enabled: false })
})
