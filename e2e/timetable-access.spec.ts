import { test, expect, request as pwRequest, type APIRequestContext, type Browser } from '@playwright/test'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'crypto'
import pool from '../lib/db'
import { COOKIE_ADMIN, COOKIE_PARENT, COOKIE_STUDENT, COOKIE_TEACHER, JWT_SECRET } from '../lib/auth-constants'
import { SCHOOL_ROLES, type SchoolRole } from '../lib/school/roles'
import { createAdminSchool } from './fixtures/admin-school'

// Who may see and change the timetable (issue #669): two schools that must never reach each other, all six school
// staff roles, teachers, students and parents. Real server, real database; both schools are deleted at the end.
// (workflow-timetable.spec.ts covers the workflow itself and the switched-off school.)

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000'
const DATE = '2027-01-04'                                                     // a Monday
const one = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(sql, params)).rows[0].id

type Who = SchoolRole | 'teacher' | 'student' | 'parent'
type School = Awaited<ReturnType<typeof makeSchool>>

async function makeSchool(tag: string) {
  const base = await createAdminSchool(tag)
  const { schoolId, suffix } = base
  await pool.query(
    `INSERT INTO school_feature_overrides (school_id, feature_key, enabled)
     SELECT $1, k, TRUE FROM unnest(ARRAY['class-timetable', 'student-portal', 'parent-portal']) k`, [schoolId])
  const teacher = (name: string, subject: string) => one(
    `INSERT INTO teachers (school_id, name, email, subject, staff_type, status, password_changed)
     VALUES ($1, $2, $3, $4, 'teaching', 'active', TRUE) RETURNING id`, [schoolId, `${name} ${tag}`, `${name}-${suffix}@test.invalid`, subject])
  const maths = await teacher('Maths', 'Maths'), science = await teacher('Science', 'Science')
  const mkClass = (grade: string) => one(
    `INSERT INTO classes (school_id, grade, section, timetable_generated_at) VALUES ($1, $2, 'A', NOW()) RETURNING id`, [schoolId, grade])
  const own = await mkClass('8'), other = await mkClass('9')
  // The Maths teacher teaches 8-A and is class teacher of 10-A, where someone else teaches. 9-A is nothing to them.
  const classTeacherOf = await mkClass('10')
  await pool.query('UPDATE classes SET class_teacher_id = $1 WHERE id = $2', [maths, classTeacherOf])
  const lesson = (classId: number, period: number, subject: string, teacherId: number) => one(
    `INSERT INTO class_timetable (class_id, school_id, day_of_week, period_number, time_from, time_to, subject_name, teacher_id, room)
     VALUES ($1, $2, 'Monday', $3, '08:30', '09:15', $4, $5, 'Room 1') RETURNING id`, [classId, schoolId, period, subject, teacherId])
  const mathsLesson = await lesson(own, 1, 'Maths', maths)
  const scienceLesson = await lesson(own, 2, 'Science', science)
  await lesson(other, 1, 'Science', science)
  await lesson(classTeacherOf, 4, 'Science', science)
  const template = await one(`INSERT INTO schedule_templates (school_id, name, settings) VALUES ($1, 'Half day', '{}') RETURNING id`, [schoolId])

  const studentId = await base.addStudent('Asha', { password_changed: true })                   // 8-A
  const parentId = await one(`INSERT INTO parents (school_id, name, phone, password_changed) VALUES ($1, 'Parent', $2, TRUE) RETURNING id`, [schoolId, base.phone()])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [studentId, parentId])

  const cookies = {} as Record<Who, { name: string; value: string }>
  const clients = {} as Record<Who, APIRequestContext>
  const add = async (who: Who, name: string, payload: object) => {
    const value = jwt.sign(payload, process.env.JWT_SECRET || JWT_SECRET, { expiresIn: '1h' })
    cookies[who] = { name, value }
    clients[who] = await pwRequest.newContext({ baseURL, timeout: 60_000, extraHTTPHeaders: { Cookie: `${name}=${value}` } })
  }
  for (const role of SCHOOL_ROLES) {
    const userId = await one(
      `INSERT INTO users (email, school_code, password_hash, role, school_id, first_login, profile_completed, status)
       VALUES ($1, $2, 'unused', $3, $4, FALSE, TRUE, 'active') RETURNING id`, [`${role}-${suffix}@test.invalid`, `${role}-${suffix}`, role, schoolId])
    const sid = randomUUID()
    await pool.query(`INSERT INTO user_sessions (id, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`, [sid, userId])
    await add(role, COOKIE_ADMIN, { userId, role, schoolId, sid, firstLogin: false, profileCompleted: true })
  }
  for (const [kind, id, cookie] of [['teacher', maths, COOKIE_TEACHER], ['student', studentId, COOKIE_STUDENT], ['parent', parentId, COOKIE_PARENT]] as const) {
    const sid = randomUUID()
    await pool.query(
      `INSERT INTO portal_sessions (id, actor_type, actor_id, school_id, expires_at) VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour')`, [sid, kind, id, schoolId])
    await add(kind, cookie, { [`${kind}Id`]: id, schoolId, role: kind, passwordChanged: true, sid })
  }
  return {
    schoolId, maths, science, own, other, classTeacherOf, mathsLesson, scienceLesson, template, clients, cookies,
    cleanup: async () => { await Promise.all(Object.values(clients).map(c => c.dispose())); await base.cleanup() },
  }
}

const lessonRow = async (id: number) => (await pool.query(
  `SELECT class_id, subject_name, teacher_id, room FROM class_timetable WHERE id = $1`, [id])).rows[0]

test.describe('Timetable: who can see and change it', () => {
  let a: School, b: School
  test.beforeAll(async () => { a = await makeSchool('tta'); b = await makeSchool('ttb') })
  test.afterAll(async () => { await a?.cleanup(); await b?.cleanup() })

  /** The status of one call as `who`. */
  const status = async (who: APIRequestContext, method: 'get' | 'put' | 'post' | 'patch' | 'delete', url: string, data?: unknown) =>
    (await who[method](url, data === undefined ? {} : { data })).status()
  const edit = (s: School, extra: object = {}) => ({
    school_id: s.schoolId, class_id: s.own, day_of_week: 'Monday', period_number: 1, subject_name: 'Maths', teacher_id: s.maths, ...extra,
  })

  test('a school cannot change another school’s lessons, or use its teachers and templates', async () => {
    const admin = a.clients.school_admin
    const before = await lessonRow(b.mathsLesson)
    const tries: [string, object][] = [
      ['change by class and period', edit(a, { class_id: b.own, subject_name: 'Taken over', teacher_id: null })],
      ['clear by class and period', edit(a, { class_id: b.own, subject_name: null, teacher_id: null })],
      ['change by lesson id', edit(a, { id: b.mathsLesson, subject_name: 'Taken over' })],
      ['give own lesson to their teacher', edit(a, { teacher_id: b.maths })],
      ['give a whole subject to their teacher', edit(a, { teacher_id: b.maths, apply_to_subject: true })],
      ['use their template', edit(a, { template_id: b.template })],
    ]
    for (const [name, body] of tries) expect.soft(await status(admin, 'put', '/api/class-timetable', body), name).toBe(404)
    expect.soft(await lessonRow(b.mathsLesson), 'their lesson is untouched').toEqual(before)
    expect.soft((await lessonRow(a.mathsLesson)).teacher_id, 'our lesson keeps our teacher').toBe(a.maths)
    expect.soft(await status(admin, 'delete', `/api/class-timetable?school_id=${a.schoolId}&class_id=${b.own}`)).toBe(404)
  })

  test('a school never sees another school’s timetable, even just after that school looked at it', async () => {
    const url = (s: School) => `/api/class-timetable?school_id=${s.schoolId}&class_id=${b.own}`
    expect(await status(b.clients.school_admin, 'get', url(b))).toBe(200)          // fills the saved (cached) copy
    const res = await a.clients.school_admin.get(url(a))
    expect.soft(res.status()).toBe(404)
    expect.soft(await res.text()).not.toContain('Maths ttb')
    expect.soft(await status(a.clients.school_admin, 'get', url(b))).toBe(403)
  })

  test('staff roles: who can look, edit and publish', async () => {
    const may: Record<SchoolRole, { look: boolean; edit: boolean; publish: boolean }> = {
      school_admin: { look: true, edit: true, publish: true },
      principal: { look: true, edit: true, publish: true },
      vice_principal: { look: true, edit: true, publish: true },
      academic_coordinator: { look: true, edit: true, publish: false },
      accountant: { look: false, edit: false, publish: false },
      receptionist: { look: false, edit: false, publish: false },
    }
    for (const role of SCHOOL_ROLES) {
      const c = a.clients[role]
      const check = async (what: string, allowed: boolean, got: number) => allowed
        ? expect.soft(got, `${role} may ${what}`).toBeLessThan(300)
        : expect.soft([401, 403], `${role} must not ${what} (got ${got})`).toContain(got)
      for (const url of ['/api/class-timetable', '/api/class-timetable/conflicts', '/api/class-timetable/health', '/api/school-schedule', '/api/schedule-templates', '/api/timetable-versions']) {
        await check(`look at ${url}`, may[role].look, await status(c, 'get', `${url}?school_id=${a.schoolId}`))
      }
      await check('look at a teacher’s week', may[role].look, await status(c, 'get', `/api/timetable?teacher_id=${a.maths}`))
      await check('edit a lesson', may[role].edit, await status(c, 'put', '/api/class-timetable', edit(a, { id: a.mathsLesson, room: `By ${role}`.slice(0, 50) })))
      await check('publish', may[role].publish, await status(c, 'post', '/api/class-timetable/circulate', { school_id: a.schoolId, class_id: a.own }))
      const version = await one(`INSERT INTO timetable_versions (school_id, name, status) VALUES ($1, 'v', 'confirmed') RETURNING id`, [a.schoolId])
      await check('publish a version', may[role].publish, await status(c, 'post', `/api/timetable-versions/${version}/circulate`, { school_id: a.schoolId }))
    }
    // Publishing has one door: a version cannot be marked as published by editing it.
    const draft = await one(`INSERT INTO timetable_versions (school_id, name) VALUES ($1, 'v') RETURNING id`, [a.schoolId])
    expect.soft(await status(a.clients.academic_coordinator, 'patch', `/api/timetable-versions/${draft}`, { status: 'circulated' })).toBe(400)
    expect.soft(await status(a.clients.academic_coordinator, 'patch', `/api/timetable-versions/${draft}`, { status: 'confirmed' })).toBe(200)
  })

  test('teachers look but do not edit, not even their own lesson; they can still block their own times', async () => {
    const { teacher } = a.clients
    const before = await lessonRow(a.mathsLesson)
    expect.soft(await status(teacher, 'put', '/api/class-timetable', edit(a, { id: a.mathsLesson, room: 'Moved by teacher' }))).toBe(403)
    expect.soft(await status(teacher, 'put', '/api/class-timetable', edit(a, { period_number: 5 })), 'take a free period').toBe(403)
    expect.soft(await lessonRow(a.mathsLesson)).toEqual(before)
    expect.soft(await status(teacher, 'get', `/api/timetable?teacher_id=${a.maths}&school_id=${a.schoolId}`)).toBe(200)
    expect.soft(await status(teacher, 'post', '/api/teacher-availability', { teacher_id: a.maths, school_id: a.schoolId, day_of_week: 'Friday', period_number: 2 })).toBe(201)
    expect.soft(await status(teacher, 'post', '/api/teacher-availability', { teacher_id: a.science, school_id: a.schoolId, day_of_week: 'Friday', period_number: 2 })).toBe(403)
  })

  test('teachers see only the classes they teach, their own class and their own week', async () => {
    const get = (url: string) => status(a.clients.teacher, 'get', url)
    const cls = (id: number) => `/api/class-timetable?school_id=${a.schoolId}&class_id=${id}`
    expect.soft(await get(cls(a.own)), 'a class they teach').toBe(200)
    expect.soft(await get(cls(a.classTeacherOf)), 'the class they are class teacher of').toBe(200)
    expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}&teacher_id=${a.maths}`), 'their own lessons').toBe(200)
    expect.soft(await get(cls(a.other)), 'a class they do not teach').toBe(403)
    expect.soft(await get(cls(b.own)), 'a class in another school').toBe(403)
    expect.soft(await get(`/api/parent/timetable?school_id=${a.schoolId}&class_id=${a.other}`), 'the same class, another way').toBe(403)
    expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}`), 'the whole school').toBe(403)
    expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}&teacher_id=${a.science}`), 'a colleague’s lessons').toBe(403)
    expect.soft(await get(`/api/timetable?teacher_id=${a.science}`), 'a colleague’s week').toBe(403)
    const q = `/api/substitutes?school_id=${a.schoolId}`
    expect.soft(await get(`${q}&substitute_teacher_id=${a.maths}`), 'own cover duties').toBe(200)
    expect.soft(await get(`${q}&class_id=${a.own}`), 'cover in a class they teach').toBe(200)
    for (const [name, extra] of [['a colleague’s duties', `substitute_teacher_id=${a.science}`], ['cover elsewhere', `class_id=${a.other}`],
      ['cover in the whole school', `date=${DATE}`], ['who is free', 'day=Monday&period=1']]) expect.soft(await get(`${q}&${extra}`), name).toBe(403)
  })

  test('students see only their own class and parents only their children’s', async () => {
    for (const who of ['student', 'parent'] as const) {
      const c = a.clients[who]
      const get = (url: string) => status(c, 'get', url)
      expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}&class_id=${a.own}`), `${who}: own class`).toBe(200)
      expect.soft(await get(`/api/parent/timetable?school_id=${a.schoolId}&class_id=${a.own}`), `${who}: own class today`).toBe(200)
      expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}&class_id=${a.other}`), `${who}: another class`).toBe(403)
      expect.soft(await get(`/api/parent/timetable?school_id=${a.schoolId}&class_id=${a.other}`), `${who}: another class today`).toBe(403)
      expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}`), `${who}: the whole school`).toBe(403)
      expect.soft(await get(`/api/class-timetable?school_id=${a.schoolId}&teacher_id=${a.maths}`), `${who}: a teacher's lessons`).toBe(403)
      expect.soft(await get(`/api/timetable?school_id=${a.schoolId}&teacher_id=${a.maths}`), `${who}: a teacher's week`).toBe(403)
      expect.soft(await status(c, 'put', '/api/class-timetable', edit(a)), `${who}: edit`).toBe(403)
    }
  })

  test('why a teacher is absent stays with the school office', async () => {
    const leave = await one(
      `INSERT INTO leave_requests (teacher_id, school_id, leave_type, start_date, end_date, reason, status)
       VALUES ($1, $2, 'medical', $3, $3, 'Surgery', 'approved') RETURNING id`, [a.maths, a.schoolId, DATE])
    await pool.query(
      `INSERT INTO substitute_assignments (school_id, leave_request_id, original_teacher_id, substitute_teacher_id, class_id, date, day_of_week, period_number, subject_name)
       VALUES ($1, $2, $3, $4, $5, $6, 'Monday', 3, 'Maths')`, [a.schoolId, leave, a.maths, a.science, a.own, DATE])
    const q = `/api/substitutes?school_id=${a.schoolId}`
    const office = await a.clients.school_admin.get(`${q}&uncovered=true&date=${DATE}`)
    expect(office.status()).toBe(200)
    expect(await office.text()).toContain('medical')
    for (const who of ['teacher', 'student', 'parent'] as const) {
      const res = await a.clients[who].get(`${q}&uncovered=true&date=${DATE}`)
      expect.soft(res.status(), who).toBe(403)
      expect.soft(await res.text(), who).not.toContain('medical')
    }
    for (const who of ['student', 'parent'] as const) {
      const mine = await a.clients[who].get(`${q}&class_id=${a.own}&date=${DATE}`)
      expect.soft(mine.status(), `${who}: cover in own class`).toBe(200)
      expect.soft(await mine.text(), `${who}: no link to the leave request`).not.toContain('leave_request_id')
      expect.soft(await status(a.clients[who], 'get', `${q}&class_id=${a.other}`), `${who}: another class`).toBe(403)
      expect.soft(await status(a.clients[who], 'get', `${q}&date=${DATE}`), `${who}: the whole school`).toBe(403)
    }
    expect.soft(await status(a.clients.teacher, 'get', `${q}&substitute_teacher_id=${a.maths}`), 'teacher: own cover duties').toBe(200)
  })

  test('values that make no sense are refused, and nothing is saved', async () => {
    const admin = a.clients.school_admin
    const s = { school_id: a.schoolId }
    const bad: [string, 'put' | 'post' | 'patch', string, object][] = [
      ['unknown day', 'put', '/api/class-timetable', edit(a, { day_of_week: 'Someday' })],
      ['negative period', 'put', '/api/class-timetable', edit(a, { period_number: -1 })],
      ['very long room', 'put', '/api/class-timetable', edit(a, { room: 'x'.repeat(51) })],
      ['time that is not a time', 'patch', '/api/class-timetable', { ...s, period_number: 1, time_from: '25:99', time_to: '09:00' }],
      ['no periods in a day', 'post', '/api/school-schedule', { ...s, periods_per_day: 0, start_time: '08:30', end_time: '15:00', morning_break_after_period: 1, morning_break_duration: 10, lunch_after_period: 2, lunch_duration: 30, afternoon_break_after_period: 3, afternoon_break_duration: 10 }],
      ['template with text for settings', 'post', '/api/schedule-templates', { ...s, name: 'Bad', settings: 'hello' }],
      ['availability on an unknown day', 'post', '/api/teacher-availability', { ...s, teacher_id: a.maths, day_of_week: 'Someday', period_number: 1 }],
      ['unknown class mode', 'post', '/api/timetable-modes', { ...s, class_id: a.own, mode: 'boss' }],
      ['swap without a day', 'post', '/api/class-timetable/swap', { ...s, class_id: a.own, slot_a: { period_number: 1 }, slot_b: { day: 'Monday', period_number: 2 } }],
      ['generate with text for a flag', 'post', '/api/class-timetable/generate', { ...s, class_id: a.own, force_replace: 'yes please' }],
    ]
    const before = await lessonRow(a.mathsLesson)
    for (const [name, method, url, body] of bad) expect.soft(await status(admin, method, url, body), name).toBe(400)
    expect.soft((await admin.put('/api/class-timetable', { headers: { 'Content-Type': 'application/json' }, data: '{broken' })).status(), 'not JSON').toBe(400)
    expect.soft(await lessonRow(a.mathsLesson)).toEqual(before)
  })

  test('swapping two lessons works with the values the admin screen sends', async () => {
    const res = await b.clients.school_admin.post('/api/class-timetable/swap', { data: {
      school_id: b.schoolId, class_id: b.own, template_id: null,
      slot_a: { day: 'Monday', period_number: 1 }, slot_b: { day: 'Monday', period_number: 2 },
    } })
    // Science also teaches 9-A in period 1, so this one is a real clash …
    expect(res.status(), await res.text()).toBe(409)
    // … and once that lesson is gone, the swap goes through.
    await pool.query(`DELETE FROM class_timetable WHERE class_id = $1`, [b.other])
    const again = await b.clients.school_admin.post('/api/class-timetable/swap', { data: {
      school_id: b.schoolId, class_id: b.own, template_id: null,
      slot_a: { day: 'Monday', period_number: 1 }, slot_b: { day: 'Monday', period_number: 2 },
    } })
    expect(again.status(), await again.text()).toBe(200)
    expect((await lessonRow(b.mathsLesson)).subject_name).toBe('Science')
    expect((await lessonRow(b.scienceLesson)).subject_name).toBe('Maths')
  })

  test('the screens match: the coordinator edits without a Publish button, the accountant has no Timetable', async ({ browser }) => {
    test.setTimeout(180_000)
    const open = async (br: Browser, role: SchoolRole) => {
      const context = await br.newContext({ baseURL, viewport: { width: 1440, height: 900 } })
      await context.addCookies([{ ...a.cookies[role], url: baseURL }])
      const page = await context.newPage()
      await page.goto('/school-admin?tab=timetable')
      return { context, page }
    }
    const coordinator = await open(browser, 'academic_coordinator')
    await expect(coordinator.page.getByText('Teacher Load Analysis')).toBeVisible({ timeout: 60_000 })
    await coordinator.page.getByText('Section A', { exact: true }).first().click()
    await expect(coordinator.page.getByRole('button', { name: 'Edit Slots' })).toBeVisible({ timeout: 30_000 })
    await expect(coordinator.page.getByRole('button', { name: /^(✓ )?publish/i })).toHaveCount(0)      // not the class card's '● Published'
    await coordinator.context.close()

    const admin = await open(browser, 'school_admin')
    await expect(admin.page.getByTestId('timetable-publish-all')).toBeVisible({ timeout: 60_000 })
    await admin.page.getByText('Section A', { exact: true }).first().click()
    await expect(admin.page.getByTestId('timetable-publish')).toBeVisible({ timeout: 30_000 })
    await admin.context.close()

    const accountant = await open(browser, 'accountant')
    await expect(accountant.page.getByText('Expenses', { exact: true }).first()).toBeVisible({ timeout: 60_000 })
    await expect(accountant.page.getByText('Teacher Load Analysis')).toHaveCount(0)
    await accountant.context.close()
  })
})
