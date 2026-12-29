import { test, expect, type Browser, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'crypto'
import pool from '../lib/db'
import { COOKIE_ADMIN, JWT_SECRET } from '../lib/auth-constants'
import { createAdminSchool, type AdminSchool } from './fixtures/admin-school'

// Swapping two lessons and undoing it on the real admin screen (issue #670). What the screen shows must always be
// what is saved. Real server, real database; every test starts from the same lessons, and the school is deleted.

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000'
const one = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(sql, params)).rows[0].id

test.describe('Timetable: swap and undo', () => {
  let school: AdminSchool
  let own = 0, other = 0, busy = 0                         // Class 8-A, 9-A and 10-A
  let maths = 0, science = 0, english = 0
  let coordinatorToken = ''

  const lesson = (classId: number, day: string, period: number, subject: string, teacherId: number) => pool.query(
    `INSERT INTO class_timetable (class_id, school_id, day_of_week, period_number, time_from, time_to, subject_name, teacher_id, room)
     VALUES ($1, $2, $3, $4, '08:30', '09:15', $5, $6, $7)`, [classId, school.schoolId, day, period, subject, teacherId, `${subject} room`])
  const block = (teacherId: number, day: string, period: number) => pool.query(
    `INSERT INTO teacher_unavailability (teacher_id, school_id, day_of_week, period_number) VALUES ($1, $2, $3, $4)`, [teacherId, school.schoolId, day, period])
  /** The saved Monday of 8-A, in period order. */
  const saved = async () => (await pool.query<{ subject_name: string }>(
    `SELECT subject_name FROM class_timetable WHERE class_id = $1 AND day_of_week = 'Monday' ORDER BY period_number`, [own])).rows.map(r => r.subject_name)
  const swapByApi = (a: number, b: number) => school.admin.post('/api/class-timetable/swap', { data: {
    school_id: school.schoolId, class_id: own, template_id: null, slot_a: { day: 'Monday', period_number: a }, slot_b: { day: 'Monday', period_number: b },
  } })

  test.beforeAll(async () => {
    school = await createAdminSchool('tts')
    const { schoolId, suffix } = school
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'class-timetable', TRUE)`, [schoolId])
    const teacher = (name: string, subject: string) => one(
      `INSERT INTO teachers (school_id, name, email, subject, staff_type, status, password_changed)
       VALUES ($1, $2, $3, $4, 'teaching', 'active', TRUE) RETURNING id`, [schoolId, name, `${subject}-${suffix}@test.invalid`, subject])
    maths = await teacher('Ms Rao', 'Maths'); science = await teacher('Mr Khan', 'Science'); english = await teacher('Ms Devi', 'English')
    const mkClass = (grade: string) => one(
      `INSERT INTO classes (school_id, grade, section, timetable_generated_at) VALUES ($1, $2, 'A', NOW()) RETURNING id`, [schoolId, grade])
    own = await mkClass('8'); other = await mkClass('9'); busy = await mkClass('10')
    await pool.query(`INSERT INTO class_subjects (class_id, subject_name, teacher_id, periods_per_week) VALUES ($1, 'Maths', $2, 5)`, [busy, maths])

    const userId = await one(
      `INSERT INTO users (email, school_code, password_hash, role, school_id, first_login, profile_completed, status)
       VALUES ($1, $2, 'unused', 'academic_coordinator', $3, FALSE, TRUE, 'active') RETURNING id`, [`co-${suffix}@test.invalid`, `CO-${suffix}`, schoolId])
    const sid = randomUUID()
    await pool.query(`INSERT INTO user_sessions (id, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`, [sid, userId])
    coordinatorToken = jwt.sign({ userId, role: 'academic_coordinator', schoolId, sid, firstLogin: false, profileCompleted: true },
      process.env.JWT_SECRET || JWT_SECRET, { expiresIn: '1h' })
  })
  test.afterAll(async () => { await school?.cleanup() })

  test.beforeEach(async () => {
    test.setTimeout(120_000)
    await pool.query('DELETE FROM teacher_unavailability WHERE school_id = $1', [school.schoolId])
    await pool.query('DELETE FROM class_timetable WHERE school_id = $1', [school.schoolId])
    await lesson(own, 'Monday', 1, 'Maths', maths)
    await lesson(own, 'Monday', 2, 'Science', science)
    await lesson(own, 'Monday', 3, 'English', english)
    await lesson(other, 'Monday', 3, 'Maths', maths)       // so Maths cannot move to period 3 in 8-A
    // Any change through the server clears its saved (cached) copies.
    await school.admin.patch('/api/class-timetable', { data: { school_id: school.schoolId, period_number: 1, time_from: '08:30', time_to: '09:15' } })
  })

  /** The timetable screen with one class open, as the admin or the coordinator. */
  async function open(browser: Browser, { grade = '8', as = 'admin' }: { grade?: string; as?: 'admin' | 'coordinator' } = {}) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1600, height: 1000 } })
    const page = await context.newPage()
    if (as === 'admin') await school.signIn(page, baseURL)
    else await context.addCookies([{ name: COOKIE_ADMIN, value: coordinatorToken, url: baseURL }])
    await openClass(page, grade)
    return page
  }
  async function openClass(page: Page, grade: string) {
    await page.goto('/school-admin?tab=timetable')
    await page.getByText('Section A', { exact: true }).nth(['8', '9', '10'].indexOf(grade)).click({ timeout: 60_000 })
    await expect(cell(page, 'Monday', 1)).toBeVisible({ timeout: 30_000 })
  }
  const cell = (page: Page, day: string, period: number) =>
    page.getByTestId(`timetable-slot-${day}-${period}`)
  const undoButton = (page: Page) => page.getByTestId('timetable-undo')
  const startEditing = (page: Page) => page.getByTestId('timetable-edit-slots').click()
  async function swap(page: Page, a: number, b: number) { await cell(page, 'Monday', a).click(); await cell(page, 'Monday', b).click() }
  async function shows(page: Page, ...subjects: string[]) {
    for (const [i, s] of subjects.entries()) await expect.soft(cell(page, 'Monday', i + 1), `period ${i + 1}`).toContainText(s)
  }

  for (const as of ['admin', 'coordinator'] as const) {
    test(`${as}: a swap made by clicking is saved, and undo puts it back`, async ({ browser }) => {
      const page = await open(browser, { as })
      await startEditing(page)
      await swap(page, 1, 2)
      await expect(page.getByText('Periods swapped')).toBeVisible()
      await shows(page, 'Science', 'Maths', 'English')
      await expect.poll(saved).toEqual(['Science', 'Maths', 'English'])

      await undoButton(page).click()
      await shows(page, 'Maths', 'Science', 'English')
      await expect.poll(saved).toEqual(['Maths', 'Science', 'English'])
      await expect(undoButton(page)).toBeDisabled()

      await swap(page, 1, 2)
      await expect.poll(saved).toEqual(['Science', 'Maths', 'English'])
      await openClass(page, '8')                           // a fresh load
      await shows(page, 'Science', 'Maths', 'English')
      await page.context().close()
    })
  }

  test('a swap into a period a teacher cannot teach is refused, whichever lesson is theirs', async () => {
    await block(science, 'Monday', 1)
    for (const [a, b] of [[1, 2], [2, 1]]) {
      const res = await swapByApi(a, b)
      expect.soft(res.status(), `${a} with ${b}`).toBe(409)
      expect.soft((await res.json()).error, 'says who and when').toMatch(/Mr Khan.*Monday P1/)
    }
    expect(await saved()).toEqual(['Maths', 'Science', 'English'])
    // The same teacher can still move to a period that is free for them.
    expect((await swapByApi(2, 3)).status()).toBe(200)
  })

  test('a clash with another class names the teacher and the period', async () => {
    const res = await swapByApi(1, 3)
    expect(res.status()).toBe(409)
    expect((await res.json()).error).toMatch(/Ms Rao.*Monday P3/)
    expect(await saved()).toEqual(['Maths', 'Science', 'English'])
  })

  test('two lessons of the same teacher can always change places', async () => {
    await pool.query(`UPDATE class_timetable SET teacher_id = $1 WHERE class_id = $2 AND period_number = 2`, [maths, own])
    await block(maths, 'Monday', 1)
    expect((await swapByApi(1, 2)).status()).toBe(200)
    expect(await saved()).toEqual(['Science', 'Maths', 'English'])
  })

  test('a teacher’s lessons are up to date right after a swap or a new period time', async () => {
    const lessons = async () => (await (await school.admin.get(`/api/class-timetable?school_id=${school.schoolId}&teacher_id=${science}`)).json())
      .map((l: { period_number: number; time_from: string }) => `${l.period_number} ${l.time_from}`)
    expect(await lessons()).toEqual(['2 08:30'])
    expect((await swapByApi(1, 2)).status()).toBe(200)
    expect(await lessons()).toEqual(['1 08:30'])
    expect((await school.admin.patch('/api/class-timetable', { data: { school_id: school.schoolId, period_number: 1, time_from: '08:00', time_to: '08:45' } })).status()).toBe(200)
    expect(await lessons()).toEqual(['1 08:00'])
  })

  test('a refused swap says why, moves nothing and leaves nothing to undo', async ({ browser }) => {
    const page = await open(browser)
    await startEditing(page)
    await lesson(other, 'Monday', 2, 'Maths', maths)       // given to them after the screen was opened
    await swap(page, 1, 2)
    await expect.soft(page.getByText(/Ms Rao.*Monday P2/)).toBeVisible()
    await shows(page, 'Maths', 'Science', 'English')
    await expect.soft(undoButton(page)).toBeDisabled()
    expect(await saved()).toEqual(['Maths', 'Science', 'English'])
    await page.context().close()
  })

  test('without a connection a swap moves nothing and leaves nothing to undo', async ({ browser }) => {
    const page = await open(browser)
    await startEditing(page)
    await page.route('**/api/class-timetable/swap', route => route.abort())
    await swap(page, 1, 2)
    await expect.soft(page.getByTestId('timetable-swap-message')).toContainText('connection dropped')
    await shows(page, 'Maths', 'Science', 'English')
    await expect.soft(undoButton(page)).toBeDisabled()
    await page.context().close()
  })

  test('an undo the server refuses says so and keeps showing what is saved', async ({ browser }) => {
    const page = await open(browser)
    await startEditing(page)
    await swap(page, 1, 2)
    await expect.poll(saved).toEqual(['Science', 'Maths', 'English'])
    await lesson(other, 'Monday', 1, 'Maths', maths)       // Maths can no longer go back to period 1
    await undoButton(page).click()
    await expect.soft(page.getByText(/Ms Rao.*Monday P1/)).toBeVisible()
    await shows(page, 'Science', 'Maths', 'English')
    expect(await saved()).toEqual(['Science', 'Maths', 'English'])
    await page.context().close()
  })

  test('"Swap this slot to fix" says why when it is refused', async ({ browser }) => {
    await lesson(busy, 'Tuesday', 1, 'Maths', maths)
    await lesson(busy, 'Tuesday', 2, 'Science', science)
    await lesson(other, 'Tuesday', 1, 'Maths', maths)      // the class's only teacher is busy in period 1 …
    await lesson(other, 'Tuesday', 2, 'Maths', maths)      // … and in period 2, so the suggested swap cannot work
    const page = await open(browser, { grade: '10' })
    await cell(page, 'Tuesday', 1).click()
    await page.getByTestId('timetable-swap-hints').click()
    await page.getByRole('button', { name: /Science.*Tuesday/ }).click()
    await expect(page.getByText(/Ms Rao.*Tuesday P2/)).toBeVisible()
    await page.context().close()
  })
})
