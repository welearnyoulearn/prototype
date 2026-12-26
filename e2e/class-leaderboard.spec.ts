// End to end: the Class Circle leaderboard with real logins and the real API.
//
// It seeds its own school straight into the database, so it only runs against a throwaway LOCAL database that the app
// under test uses too:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55444/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/class-leaderboard.spec.ts
import { test, expect as baseExpect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const expect = baseExpect.configure({ timeout: 30_000 }) // dev mode compiles each route on its first request
const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const API = '/api/student/class-circle/leaderboard'
const roll = (n: number) => `e2e-board-${n}-${RUN}`
let pool: Pool, school = 0
const ids: number[] = []

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id
const pay = (n: number, points: number, action = 'daily_quiz_done') =>
  pool.query('INSERT INTO student_points (student_id, school_id, action_type, points) VALUES ($1, $2, $3, $4)', [ids[n], school, action, points])

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  school = await id('INSERT INTO schools (name) VALUES ($1)', [`E2E Leaderboard School ${RUN}`])
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'student-portal', TRUE)`, [school])
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '7', 'A'), ($1, '7', 'B')`, [school])
  for (const [n, [name, section]] of [['Anaya Test', 'A'], ['Bala Test', 'A'], ['Charan Venkata Satyanarayana Test', 'A'], ['Other Section Test', 'B']].entries()) {
    ids.push(await id(`INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
      VALUES ($1, $2, '7', $3, $4, $5, $6, TRUE, '2013-05-01', 'active')`, [school, name, section, roll(n), n + 1, hash]))
  }
})
test.afterAll(async () => { await pool?.end() })

async function open(page: Page, n: number) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: roll(n), password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
  await page.goto('/student?tab=class-circle')
  await expect(page.getByTestId('class-leaderboard')).toBeVisible({ timeout: 90_000 })
}

test('it is refused without a student login, and says so when nobody has points', async ({ page }) => {
  expect((await page.request.get(API)).status()).toBe(401)
  await open(page, 0)
  await expect(page.getByTestId('class-leaderboard-empty')).toBeVisible()
  await expect(page.getByTestId('class-leaderboard-class')).toHaveText('Class 7-A')
})

test('the class is ranked by points earned, and new points move it', async ({ page }) => {
  await pay(0, 40); await pay(0, 10, 'news_correct'); await pay(1, 50); await pay(2, 20); await pay(3, 900)
  await pay(1, -45, 'marketplace_redeem')
  await open(page, 2)
  const rows = page.getByTestId('class-leaderboard-table').locator('tbody tr')
  await expect(rows).toHaveText([/^1\s*Anaya Test\s*50$/, /^1\s*Bala Test\s*50$/, /^3\s*Charan .*\(you\)\s*20$/])
  await expect(page.getByTestId('class-leaderboard-me')).toContainText('You are 3rd of 3 · 20 points earned')
  await expect(page.getByTestId('class-leaderboard')).not.toContainText('Other Section')

  await pay(2, 100)
  await page.goto('/student?tab=dashboard')
  await page.goto('/student?tab=class-circle')
  await expect(page.getByTestId('class-leaderboard-me')).toContainText('You are 1st of 3 · 120 points earned')

  // Asking for another class changes nothing, and no student ids are sent.
  const data = await (await page.request.get(`${API}?section=B&student_id=${ids[3]}`)).json() as { section: string; rows: object[] }
  expect(data.section).toBe('A')
  expect(Object.keys(data.rows[0]).sort()).toEqual(['isMe', 'name', 'points', 'rank'])
})

test('it refreshes by itself when the student comes back to it', async ({ page }) => {
  await open(page, 0)
  await expect(page.getByTestId('class-leaderboard-me')).toContainText('You are 2nd')
  await pay(0, 200)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByTestId('class-leaderboard-me')).toContainText('You are 1st of 3 · 250 points earned')
})

test('a failure can be retried, and it fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  let fail = true
  await page.route(`**${API}`, r => (fail ? r.fulfill({ status: 500, json: { error: 'x' } }) : r.continue()))
  await open(page, 2)
  await expect(page.getByTestId('class-leaderboard-error')).toBeVisible()
  fail = false
  await page.getByTestId('class-leaderboard-error').getByRole('button').click()
  await expect(page.getByTestId('class-leaderboard-table')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
