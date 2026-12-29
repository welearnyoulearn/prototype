// End to end: the changes from the parents' and schools' feedback (#671), through the real APIs with real logins
// and no browser.
//
//   The school portal has no wellbeing alerts or careers screen and sees only counts of psychologist sessions →
//   a child's very low check-in reaches the parents only → a bus driver's login runs the bus, stops are saved with
//   their map position, and the parent sees the driver's name and phone with the bus position → parents can open
//   doubt sessions with tutors and sessions with career counsellors, each behind its own feature.
//
// It seeds its own school and users straight into the database, so it only runs against a throwaway LOCAL
// database and refuses anything else:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/feature-feedback-671.spec.ts
import { test, expect, request as pwRequest, type APIRequestContext } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const ids = { school: 0, student: 0, parent: 0, driver: 0, teacher: 0, route: 0, stop: 0 }
const who = {
  admin: `e2e-671-admin-${RUN}@test.invalid`, driver: `e2e-671-driver-${RUN}@test.invalid`, teacher: `e2e-671-teacher-${RUN}@test.invalid`,
  parent: `e2e-671-parent-${RUN}@test.invalid`, roll: `e2e-671-${RUN}`,
}
let pool: Pool
let admin: APIRequestContext, driver: APIRequestContext, parent: APIRequestContext, student: APIRequestContext

async function signIn(baseURL: string, url: string, data: Record<string, string>) {
  const ctx = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
  const res = await ctx.post(url, { data })
  expect(res.status(), `${url} → ${await res.text()}`).toBe(200)
  return ctx
}

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  ids.school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Feedback ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [ids.school])
  for (const f of ['student-portal', 'parent-portal', 'teacher-portal', 'mood-checkin', 'stress-helper', 'expert-sessions', 'tuitions', 'careers', 'bus-tracking']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [ids.school, f])
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '9', 'A')`, [ids.school])
  ids.student = (await pool.query<{ id: number }>(
    `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, 'Kiran Test', '9', 'A', $2, 3, $3, TRUE, '2011-05-01', 'active') RETURNING id`, [ids.school, who.roll, hash])).rows[0].id
  ids.parent = (await pool.query<{ id: number }>(
    `INSERT INTO parents (school_id, name, email, phone, password_hash, password_changed, date_of_birth) VALUES ($1, 'Parent Test', $2, $3, $4, TRUE, '1985-03-01') RETURNING id`,
    [ids.school, who.parent, `8${RUN.padStart(9, '0')}`, hash])).rows[0].id
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [ids.student, ids.parent])
  for (const [key, email, type, phone] of [['driver', who.driver, 'bus_driver', '98480 22334'], ['teacher', who.teacher, 'teaching', '90000 11111']] as const) {
    ids[key] = (await pool.query<{ id: number }>(
      `INSERT INTO teachers (school_id, name, email, phone, subject, staff_type, status, password_hash, password_changed)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, TRUE) RETURNING id`,
      [ids.school, key === 'driver' ? 'Venkat Driver' : 'Latha Teacher', email, phone, type === 'teaching' ? 'Maths' : null, type, hash])).rows[0].id
  }
  await pool.query(
    `INSERT INTO users (email, school_code, password_hash, role, school_id, first_login, profile_completed, status) VALUES ($1, $2, $3, 'school_admin', $4, FALSE, TRUE, 'active')`,
    [who.admin, `fb671-e2e-${RUN}`, hash, ids.school])
})

test.afterAll(async () => {
  for (const c of [admin, driver, parent, student]) await c?.dispose()
  await pool?.end()
})

test('the school sees no wellbeing alerts or careers, and only counts of psychologist sessions', async ({ baseURL }) => {
  admin = await signIn(baseURL!, '/api/auth/login', { email: who.admin, password: PASSWORD })
  expect((await admin.get('/api/school/mood')).status()).toBe(404)
  expect((await admin.get('/api/school/careers')).status()).toBe(404)
  const res = await admin.get('/api/school/expert-sessions')
  expect(res.status(), await res.text()).toBe(200)
  const counts = await res.json()
  expect(counts).toMatchObject({ total: 0, upcoming: 0 })
  expect(counts.months).toHaveLength(6)
  expect(JSON.stringify(counts)).not.toMatch(/Kiran|name/)
})

test('a very low check-in reaches the parents only', async ({ baseURL }) => {
  student = await signIn(baseURL!, '/api/student/auth/login', { rollNumber: who.roll, password: PASSWORD })
  const res = await student.post('/api/student/mood', { data: { mood: 'very_low', reason: 'friends', wants_talk: true } })
  expect(res.status(), await res.text()).toBe(200)
  const { rows } = await pool.query<{ recipient_parent_id: number | null; recipient_teacher_id: number | null; recipient_school_id: number | null; message: string }>(
    `SELECT recipient_parent_id, recipient_teacher_id, recipient_school_id, message FROM notifications WHERE school_id = $1 AND type = 'mood_alert'`, [ids.school])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ recipient_parent_id: ids.parent, recipient_teacher_id: null, recipient_school_id: null })
  expect(rows[0].message).toMatch(/book a session with a WLYL psychologist in Wellbeing/)
  expect(rows[0].message).not.toMatch(/friends/)
})

test('a bus driver runs the bus, and the parent sees the driver and the bus', async ({ baseURL }) => {
  const view = await (await admin.get('/api/school/bus')).json()
  expect(view.staff[0]).toMatchObject({ id: ids.driver, driver: true })
  const saved = await admin.post('/api/school/bus', { data: {
    action: 'route', name: 'Route 7', vehicleNo: 'TS 09 AB 1234', attendantId: ids.driver,
    stops: [{ name: 'Gandhi Nagar', lat: 17.42012, lng: 78.40011 }, { name: 'Market', lat: null, lng: null }],
  } })
  expect(saved.status(), await saved.text()).toBe(200)
  const route = (await (await admin.get('/api/school/bus')).json()).routes.find((r: { name: string }) => r.name === 'Route 7')
  ids.route = route.id; ids.stop = route.stops[0].id
  expect(route.stops[0]).toMatchObject({ lat: 17.42012, lng: 78.40011 })
  expect((await admin.post('/api/school/bus', { data: { action: 'rider', studentId: ids.student, routeId: ids.route, stopId: ids.stop } })).status()).toBe(200)

  driver = await signIn(baseURL!, '/api/teacher/auth/login', { email: who.driver, password: PASSWORD })
  const me = await (await driver.get('/api/teacher/auth/me')).json()
  expect(me.staff_type ?? me.teacher?.staff_type).toBe('bus_driver')
  const mine = await (await driver.get('/api/teacher/bus')).json()
  expect(mine.routes.map((r: { id: number }) => r.id)).toEqual([ids.route])
  const start = await driver.post('/api/teacher/bus', { data: { action: 'start', routeId: ids.route, direction: 'to_school' } })
  expect(start.status(), await start.text()).toBe(200)
  const { tripId } = await start.json()
  expect((await driver.post('/api/teacher/bus', { data: { action: 'position', tripId, lat: 17.4302, lng: 78.4001, accuracy: 12 } })).status()).toBe(200)
  expect((await driver.post('/api/teacher/bus', { data: { action: 'rider', tripId, studentId: ids.student, kind: 'boarded' } })).status()).toBe(200)

  parent = await signIn(baseURL!, '/api/parent/auth/login', { identifier: who.parent, password: PASSWORD })
  const bus = await (await parent.get(`/api/parent/bus?student_id=${ids.student}`)).json()
  expect(bus.driver).toEqual({ name: 'Venkat Driver', phone: '98480 22334' })
  expect(bus.trip).toMatchObject({ direction: 'to_school', lat: 17.4302, lng: 78.4001 })
  expect(bus.today.map((e: { kind: string }) => e.kind)).toContain('boarded')

  // A teacher who rides along is named, but their phone is not shared.
  expect((await driver.post('/api/teacher/bus', { data: { action: 'end', tripId } })).status()).toBe(200)
  expect((await admin.post('/api/school/bus', { data: { action: 'route', id: ids.route, name: 'Route 7', vehicleNo: 'TS 09 AB 1234', attendantId: ids.teacher, stops: route.stops } })).status()).toBe(200)
  expect((await (await parent.get(`/api/parent/bus?student_id=${ids.student}`)).json()).driver).toEqual({ name: 'Latha Teacher', phone: null })
})

test('parents can open doubt sessions and career sessions, each behind its own feature', async () => {
  for (const kind of ['psychologist', 'tutor', 'career_counsellor']) {
    const res = await parent.get(`/api/parent/experts?kind=${kind}`)
    expect(res.status(), `${kind}: ${await res.text()}`).toBe(200)
    expect(Array.isArray((await res.json()).experts)).toBe(true)
  }
  expect((await parent.get('/api/parent/experts?kind=astrologer')).status()).toBe(400)
  await pool.query(`UPDATE school_feature_overrides SET enabled = FALSE WHERE school_id = $1 AND feature_key = 'careers'`, [ids.school])
  await expect.poll(async () => (await parent.get('/api/parent/experts?kind=career_counsellor')).status(), { timeout: 60_000 }).toBe(403)
  expect((await parent.get('/api/parent/experts?kind=tutor')).status()).toBe(200)
})
