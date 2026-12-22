// End to end: the "WLYL Help" tab inside each portal (#590).
//
//   each role signs in → opens WLYL Help from the menu → sees only its own guides → searches → opens a guide in the
//   portal → Back returns to the list.
//
// It seeds its own school straight into the database, so it only runs against a throwaway LOCAL database:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_help_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/portal-help.spec.ts
// The app under test must use the same database.
import { randomUUID } from 'node:crypto'
import { test, expect as baseExpect } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

// In dev mode a portal's first visit compiles for 10-60 s.
const expect = baseExpect.configure({ timeout: 90_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ timeout: 240_000 })

const tag = Date.now().toString(36)
const password = `E2e!${randomUUID()}aA1`
const mail = (who: string) => `help-${who}-${tag}@test.invalid`
let pool: Pool
let school = 0

const PORTALS = [
  { role: 'school-admin', nav: 'nav-help', login: '/api/auth/login', body: { email: mail('admin') }, search: 'add students from Excel', guide: 'add-students-by-excel-upload', notMine: 'parent-pay-fees-by-upi' },
  { role: 'teacher', nav: 'teacher-nav-help', login: '/api/teacher/auth/login', body: { email: mail('teacher') }, search: 'mark attendance', guide: 'teacher-mark-attendance', notMine: 'fee-setup-fee-plan' },
  { role: 'student', nav: 'student-nav-help', login: '/api/student/auth/login', body: { rollNumber: `help-stu-${tag}` }, search: 'daily quiz', guide: 'student-daily-quiz', notMine: 'teacher-enter-exam-marks' },
  { role: 'parent', nav: 'parent-nav-help', login: '/api/parent/auth/login', body: { identifier: mail('parent') }, search: 'pay fees', guide: 'parent-pay-fees-by-upi', notMine: 'fee-setup-fee-plan' },
] as const

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const id = async (sql: string, args: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
  const hash = await bcrypt.hash(password, 10)
  school = await id(`INSERT INTO schools (name, school_code) VALUES ('Help E2E School', $1)`, [`help-e2e-${tag}`])
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) SELECT $1, k, TRUE FROM unnest(ARRAY['student-portal','parent-portal']) k`, [school])
  const teacher = await id(`INSERT INTO teachers (school_id, name, email, password_hash, password_changed, status) VALUES ($1, 'Help Teacher', $2, $3, TRUE, 'active')`, [school, mail('teacher'), hash])
  await pool.query(`INSERT INTO classes (school_id, grade, section, class_teacher_id) VALUES ($1, '9', 'A', $2)`, [school, teacher])
  const student = await id(`INSERT INTO students (school_id, name, grade, section, roll_number, password_hash, password_changed, date_of_birth, status) VALUES ($1, 'Help Student', '9', 'A', $2, $3, TRUE, '2012-05-01', 'active')`, [school, `help-stu-${tag}`, hash])
  const parent = await id(`INSERT INTO parents (school_id, name, email, password_hash, password_changed) VALUES ($1, 'Help Parent', $2, $3, TRUE)`, [school, mail('parent'), hash])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [student, parent])
  await pool.query(`INSERT INTO users (email, school_code, password_hash, role, school_id, first_login, profile_completed, status) VALUES ($1, $2, $3, 'school_admin', $4, FALSE, TRUE, 'active')`, [mail('admin'), `help-e2e-${tag}`, hash, school])
})

test.afterAll(async () => {
  await pool?.query(`DELETE FROM users WHERE school_id = $1`, [school])
  await pool?.query(`DELETE FROM schools WHERE id = $1`, [school])
  await pool?.end()
})

for (const p of PORTALS) {
  test(`${p.role}: WLYL Help opens in the portal and shows only that role's guides`, async ({ page, baseURL }) => {
    const res = await page.request.post(p.login, { data: { ...p.body, password }, headers: { Origin: baseURL! } })
    expect(res.status(), await res.text()).toBe(200)
    await page.goto(`/${p.role}`)
    await page.getByTestId(p.nav).click({ timeout: 120_000 })
    const help = page.getByTestId(`portal-help-${p.role}`)
    await expect(help.getByTestId(`portal-help-guide-${p.guide}`)).toBeVisible()
    await expect(help.getByTestId(`portal-help-guide-${p.notMine}`)).toHaveCount(0)
    await expect(help.getByTestId('portal-help-contact')).toBeVisible()

    await help.getByTestId('portal-help-search').fill(p.search)
    await help.getByTestId('portal-help-results').getByTestId(`portal-help-guide-${p.guide}`).click()
    await expect(help.getByTestId('help-steps').locator('li').first()).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/${p.role}\\?.*guide=${p.guide}`))
    await page.goBack()
    await expect(help.getByTestId('portal-help-search')).toBeVisible()
    await expect(help.getByTestId('portal-help-guide')).toHaveCount(0)

    await help.getByTestId('portal-help-search').fill('qwxvzz')
    await expect(help.getByTestId('portal-help-no-results')).toBeVisible()
  })
}

test('the guide endpoints check their input', async ({ request }) => {
  expect((await request.get('/api/help/guides')).status()).toBe(400)
  expect((await request.get('/api/help/guides?role=nobody')).status()).toBe(400)
  expect((await request.get('/api/help/guides/no-such-guide-x')).status()).toBe(404)
  expect((await request.post('/api/help/ask', { data: { q: 'pay fees', role: 'nobody' } })).status()).toBe(400)
})
