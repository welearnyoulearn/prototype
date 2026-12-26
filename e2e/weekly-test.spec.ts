// End to end: the Weekly Test with real logins and the real API.
//
//   not signed in / feature off are refused → a student takes the test and finishes → a classmate's answer after the
//   deadline is refused, on the screen and by the API → no score before the results are out → ranking, participants
//   and history afterwards.
//
// It seeds its own school straight into the database, so it only runs against a throwaway LOCAL database that the app
// under test uses too:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55444/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/weekly-test.spec.ts
// The test must also pass on days when no weekly test is open, so the seeded test gets its own times and only the
// home screen's "this week" state is set in the browser. Making the questions and the real timetable are covered by
// lib/weeklyTest/*.test.ts.
import { test, expect as baseExpect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'
import { currentRound } from '../lib/weeklyTest/rules'
import type { Overview, ResultsView } from '../lib/weeklyTest/service'

const expect = baseExpect.configure({ timeout: 30_000 }) // dev mode compiles each route on its first request
const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const API = '/api/student/weekly-test'
const roll = (n: number) => `e2e-weekly-${n}-${RUN}`
const parentMail = (n: number) => `weekly-parent-${n}-${RUN}@example.test`
let pool: Pool, school = 0, testId = 0

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  school = await id(`INSERT INTO schools (name) VALUES ($1)`, [`E2E Weekly Test School ${RUN}`])
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'student-portal', TRUE), ($1, 'weekly-test', TRUE), ($1, 'parent-portal', TRUE)`, [school])
  const cls = await id(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '7', 'A')`, [school])
  for (const [n, name] of ['Anaya Test', 'Bala Test', 'Charan Test'].entries()) {
    await pool.query(`INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
      VALUES ($1, $2, '7', 'A', $3, $4, $5, TRUE, '2013-05-01', 'active')`, [school, name, roll(n), n + 1, hash])
  }
  // Anaya's parent, and Charan's.
  for (const n of [0, 2]) {
    const parent = await id(`INSERT INTO parents (school_id, name, email, password_hash, password_changed) VALUES ($1, 'Parent Test', $2, $3, TRUE)`, [school, parentMail(n), hash])
    await pool.query(`INSERT INTO student_parents (parent_id, student_id) SELECT $1, id FROM students WHERE roll_number = $2`, [parent, roll(n)])
  }
  const other = await id(`INSERT INTO schools (name) VALUES ($1)`, [`E2E No Weekly Test ${RUN}`])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'student-portal', TRUE)`, [other])
  await pool.query(`INSERT INTO students (school_id, name, grade, section, roll_number, password_hash, password_changed, status) VALUES ($1, 'Off Test', '7', 'A', $2, $3, TRUE, 'active')`, [other, roll(9), hash])

  testId = await id(`INSERT INTO class_weekly_tests (school_id, class_id, week_start, opens_at, closes_at, results_at)
    VALUES ($1, $2, $3, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 day')`, [school, cls, currentRound(new Date()).weekStart])
  await pool.query(`INSERT INTO class_weekly_test_questions (test_id, position, source, subject_name, topic_name, language, stem, options, correct_index, explanation, fingerprint)
    SELECT $1, n, CASE WHEN n % 2 = 0 THEN 'bank' ELSE 'daily' END, 'Maths', 'Integers', 'english', 'What is ' || n || ' + 1?',
           to_jsonb(ARRAY['zero', (n + 1)::text, 'minus one', 'a hundred']), 1, 'Add one.', 'e2e-' || n FROM generate_series(1, 30) n`, [testId])
})
test.afterAll(async () => { await pool?.end() })

async function signIn(page: Page, n: number) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: roll(n), password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
}
async function openPage(page: Page) {
  await page.route(`**${API}`, async route => {
    const res = await route.fetch()
    const data = await res.json() as Overview
    const { rows: [t] } = await pool.query<{ open: boolean; closes_at: Date }>('SELECT closes_at > NOW() AS open, closes_at FROM class_weekly_tests WHERE id = $1', [testId])
    await route.fulfill({ response: res, json: { ...data, state: t.open ? 'open' : 'marking', closesAt: t.closes_at.toISOString() } })
  })
  await page.goto('/student?tab=weekly-test')
  await expect(page.getByTestId('weekly-test-title')).toBeVisible({ timeout: 120_000 })
}

test('refused without a login, for a school without the feature, and for the job without its secret', async ({ page }) => {
  expect((await page.request.get(API)).status()).toBe(401)
  expect((await page.request.get('/api/cron/weekly-test')).status()).toBeGreaterThanOrEqual(401)
  await signIn(page, 9)
  const off = await page.request.get(API)
  expect(off.status()).toBe(403)
  expect((await off.json()).code).toBe('FEATURE_DISABLED')
})

test('a started test has to be finished: no way out, and it reopens after a refresh; then the own score and answers show, no ranks', async ({ page }) => {
  await signIn(page, 0)
  await openPage(page)
  await page.getByTestId('weekly-test-action').click()
  await expect(page.getByTestId('weekly-test-stem')).toBeVisible()
  for (let i = 1; i <= 3; i++) {
    await page.getByTestId('weekly-test-option-1').click()
    await expect(page.getByTestId('weekly-test-answered')).toHaveText(`${i} / 30 answered`)
    await page.getByTestId('weekly-test-next').click()
  }
  // The menu is covered, and Back stays in the test.
  await expect(page.getByText('Save and close')).toHaveCount(0)
  await expect(page.getByTestId('student-nav-dashboard').click({ timeout: 2_000 })).rejects.toThrow()
  await page.goBack()
  await page.goBack()
  await expect(page.getByTestId('weekly-test-answered')).toHaveText('3 / 30 answered')
  expect(page.url()).toContain('tab=weekly-test')
  // A refresh asks first, then the test opens again by itself with the answers kept.
  let asked = false
  page.once('dialog', d => { asked = d.type() === 'beforeunload'; void d.accept() })
  await page.reload()
  expect(asked).toBe(true)
  await expect(page.getByTestId('weekly-test-answered')).toHaveText('3 / 30 answered')
  await page.getByTestId('weekly-test-dot-30').click()
  await page.getByTestId('weekly-test-finish').click()
  await expect(page.getByTestId('weekly-test-confirm')).toContainText('27 questions are not answered')
  await page.getByTestId('weekly-test-confirm-finish').click()
  // Straight to their own result with the right answers: no rank and no classmates yet.
  await expect(page.getByTestId('weekly-test-my-result')).toHaveText('3 / 30')
  await expect(page.getByTestId('weekly-test-subjects')).toHaveText('Maths 3/30')
  await expect(page.getByTestId('weekly-test-ranking-pending')).toBeVisible()
  await expect(page.getByTestId('weekly-test-ranking-table')).toHaveCount(0)
  await page.getByTestId('weekly-test-review').locator('summary').click()
  await expect(page.getByTestId('weekly-test-review').locator('li')).toHaveCount(30)
  await expect(page.getByTestId('weekly-test-review').locator('li').first()).toContainText('Right answer:')
  await page.getByTestId('student-nav-dashboard').click() // the menu works again
  await page.getByTestId('student-nav-weekly-test').click()
  await page.getByTestId('weekly-test-results-back').click()
  await expect(page.getByTestId('weekly-test-current')).toContainText('You scored 3 out of 30')
  await expect(page.getByTestId(`weekly-test-history-${testId}`)).toContainText('Score 3/30 · Class rank on')
  const own = await (await page.request.get(`${API}/${testId}/results`)).json() as ResultsView
  expect([own.me, own.ranking, own.review.length, own.highest, own.average]).toEqual([{ rank: null, score: 3 }, [], 30, null, null])

  // A classmate who hasn't finished gets nothing.
  await signIn(page, 2)
  const early = await page.request.get(`${API}/${testId}/results`)
  expect(early.status()).toBe(409)
  expect((await early.json()).code).toBe('RESULTS_NOT_OUT')
})

test('after the deadline an answer is refused on the screen and by the API; saved answers count', async ({ page }) => {
  await signIn(page, 1)
  await openPage(page)
  await page.getByTestId('weekly-test-action').click()
  await page.getByTestId('weekly-test-option-1').click()
  await expect(page.getByTestId('weekly-test-answered')).toHaveText('1 / 30 answered')
  await pool.query(`UPDATE class_weekly_tests SET closes_at = NOW() WHERE id = $1`, [testId])
  await page.getByTestId('weekly-test-option-0').click()
  await expect(page.getByTestId('weekly-test-notice')).toContainText('The deadline has passed')
  const { rows: [q] } = await pool.query<{ id: number }>('SELECT id FROM class_weekly_test_questions WHERE test_id = $1 LIMIT 1', [testId])
  for (const res of [
    await page.request.put(`${API}/${testId}/answers`, { data: { question_id: q.id, chosen_index: 1 } }),
    await page.request.post(`${API}/${testId}/submit`), await page.request.post(`${API}/${testId}/start`),
  ]) {
    expect(res.status()).toBe(409)
    expect((await res.json()).code).toBe('DEADLINE_PASSED')
  }
  expect((await page.request.put(`${API}/${testId}/answers`, { data: { question_id: q.id, chosen_index: 9 } })).status()).toBe(400)
})

test('after the deadline the ranking still waits; parents see the score without a rank', async ({ page }) => {
  await signIn(page, 0)
  await openPage(page)
  await page.getByTestId(`weekly-test-history-open-${testId}`).click()
  await expect(page.getByTestId('weekly-test-ranking-pending')).toBeVisible()
  await page.getByTestId('weekly-test-review').locator('summary').click()
  await expect(page.getByTestId('weekly-test-review').locator('li')).toHaveCount(30)
  await expect(page.getByTestId('weekly-test-ranking-table')).toHaveCount(0)
  await parentSignIn(page, 0)
  await page.goto('/parent?tab=weekly-test')
  await expect(page.getByTestId(`parent-weekly-test-row-${testId}`)).toContainText('3 / 30 · Class rank on')
})

test('results: every classmate sees all scores and ranks, participants and their history', async ({ page }) => {
  await pool.query(`UPDATE class_weekly_tests SET results_at = NOW() WHERE id = $1`, [testId])
  await signIn(page, 0)
  await openPage(page)
  await expect(page.getByTestId(`weekly-test-history-${testId}`)).toContainText('Score 3/30 · Rank 1 of 2')
  await page.getByTestId(`weekly-test-history-open-${testId}`).click()
  await expect(page.getByTestId('weekly-test-my-result')).toHaveText(/Rank 1\s+· 3 \/ 30/)
  await expect(page.getByTestId('weekly-test-participants')).toHaveText('2 of 3')
  const rows = page.getByTestId('weekly-test-ranking-table').locator('tbody tr')
  await expect(rows).toHaveText([/1\s*Anaya Test \(you\)\s*3\/30/, /2\s*Bala Test\s*1\/30/])
  await page.getByTestId('weekly-test-review').locator('summary').click()
  await expect(page.getByTestId('weekly-test-review').locator('li')).toHaveCount(30)

  await signIn(page, 2) // did not take part
  await openPage(page)
  await expect(page.getByTestId(`weekly-test-history-${testId}`)).toContainText('Missed')
  await page.getByTestId(`weekly-test-history-open-${testId}`).click()
  await expect(page.getByTestId('weekly-test-my-result')).toHaveText('You didn’t take this test')
  await expect(page.getByTestId('weekly-test-ranking-table').locator('tbody tr')).toHaveCount(2)
})

test('parents see only their own child: score and rank, or missed; never a classmate or another family', async ({ page }) => {
  const url = '/api/parent/weekly-test'
  const { rows } = await pool.query<{ id: number }>('SELECT id FROM students WHERE roll_number = ANY($1::text[]) ORDER BY roll_number', [[roll(0), roll(1), roll(2)]])
  const [anaya, bala] = rows.map(r => r.id)
  expect((await page.request.get(`${url}?student_id=${anaya}`)).status()).toBe(401)
  await parentSignIn(page, 0)
  expect((await page.request.get(url)).status()).toBe(400)
  expect((await page.request.get(`${url}?student_id=${bala}`)).status()).toBe(403)
  const own = await page.request.get(`${url}?student_id=${anaya}`)
  expect(own.status()).toBe(200)
  expect(await own.text()).not.toMatch(/Bala|Charan|stem|correctIndex/)

  await page.goto('/parent')
  await page.getByTestId('parent-weekly-test-card').click()
  await expect(page.getByTestId('parent-weekly-test-status')).toContainText('Completed')
  await expect(page.getByTestId(`parent-weekly-test-row-${testId}`)).toContainText('3 / 30 · Class rank 1 of 2')
  await expect(page.getByTestId(`parent-weekly-test-row-${testId}`)).toContainText('Maths 3/30')

  await parentSignIn(page, 2)
  await page.goto('/parent?tab=weekly-test')
  await expect(page.getByTestId(`parent-weekly-test-row-${testId}`)).toContainText('Missed')
})

async function parentSignIn(page: Page, n: number) {
  const res = await page.request.post('/api/parent/auth/login', { data: { identifier: parentMail(n), password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
}
