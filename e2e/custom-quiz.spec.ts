// End to end: customized quizzes with real logins and the real API.
//
//   not signed in / parent / feature off are refused → a student picks subjects and chapters, answers some and
//   finishes → right, wrong and unanswered with explanations at once → a classmate can't open the quiz.
//
// It seeds its own school straight into the database, so it only runs against a throwaway LOCAL database that the app
// under test uses too:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55444/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/custom-quiz.spec.ts
import { test, expect as baseExpect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'
import type { CustomQuizView } from '../lib/customQuiz/service'

const expect = baseExpect.configure({ timeout: 30_000 }) // dev mode compiles each route on its first request
const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const API = '/api/student/quiz/custom'
const roll = (n: number) => `e2e-custom-${n}-${RUN}`
const PARENT = `custom-parent-${RUN}@example.test`
let pool: Pool, maths = 0, science = 0, quizId = 0
const chapter: Record<string, number> = {}

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const school = await id(`INSERT INTO schools (name) VALUES ($1)`, [`E2E Custom Quiz School ${RUN}`])
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'student-portal', TRUE), ($1, 'daily-quiz', TRUE), ($1, 'parent-portal', TRUE)`, [school])
  await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1, '2026-27', '2026-06-01', '2027-04-30', TRUE)`, [school])
  const cls = await id(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '7', 'A')`, [school])
  const student = (at: number, name: string, n: number) => id(`INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
    VALUES ($1, $2, '7', 'A', $3, $4, $5, TRUE, '2013-05-01', 'active')`, [at, name, roll(n), n + 1, hash])
  const anaya = await student(school, 'Anaya Test', 0)
  await student(school, 'Bala Test', 1)
  const parent = await id(`INSERT INTO parents (school_id, name, email, password_hash, password_changed) VALUES ($1, 'Parent Test', $2, $3, TRUE)`, [school, PARENT, hash])
  await pool.query('INSERT INTO student_parents (parent_id, student_id) VALUES ($1, $2)', [parent, anaya])
  const off = await id(`INSERT INTO schools (name) VALUES ($1)`, [`E2E No Quiz ${RUN}`])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'student-portal', TRUE)`, [off])
  await student(off, 'Off Test', 9)

  const subject = async (name: string, chapters: Record<string, number>) => {
    await pool.query(`INSERT INTO class_subjects (class_id, subject_name) VALUES ($1, $2)`, [cls, name])
    const s = await id(`INSERT INTO school_subjects (school_id, subject_name, grade, academic_year, category) VALUES ($1, $2, '7', '2026-27', 'academic')`, [school, name])
    for (const [i, [title, count]] of Object.entries(chapters).entries()) {
      chapter[title] = await id(`INSERT INTO school_chapters (school_subject_id, chapter_name, chapter_order) VALUES ($1, $2, $3)`, [s, title, i])
      const topic = await id(`INSERT INTO school_topics (school_chapter_id, topic_name) VALUES ($1, $2)`, [chapter[title], `${title} basics`])
      await pool.query(`INSERT INTO quiz_questions (school_topic_id, stem, options, correct_index, explanation, source, fingerprint)
        SELECT $1::int, $2::text || ': what is ' || n || ' + 1?', to_jsonb(ARRAY['zero', (n + 1)::text, 'minus one', 'a hundred']), 1, 'Add one.', 'ai', 'e2e-' || $1::int || '-' || n FROM generate_series(1, $3::int) n`, [topic, title, count])
    }
    return s
  }
  maths = await subject('Maths', { Integers: 2, Fractions: 2, Algebra: 0 })
  science = await subject('Science', { Heat: 2 })
})
test.afterAll(async () => { await pool?.end() })

async function signIn(page: Page, n: number) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: roll(n), password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
}
async function openBuilder(page: Page) {
  await page.goto('/student?tab=daily-quiz')
  await page.getByTestId('custom-quiz-open').click({ timeout: 120_000 })
  await expect(page.getByTestId('custom-quiz-builder')).toBeVisible()
}

test('only a signed-in student of a school with the daily quiz gets in', async ({ page, browser }) => {
  expect((await page.request.get(API)).status()).toBe(401)
  expect((await page.request.post(`${API}/attempts`, { data: { chapter_ids: [1] } })).status()).toBe(401)
  const parent = await browser.newContext()
  expect((await parent.request.post('/api/parent/auth/login', { data: { identifier: PARENT, password: PASSWORD } })).status()).toBe(200)
  expect((await parent.request.get(API)).status()).toBe(401)
  await parent.close()
  await signIn(page, 9)
  expect((await page.request.get(API)).status()).toBe(403)
})

test('a student picks chapters, finishes with one unanswered, and sees right, wrong and why', async ({ page }) => {
  await signIn(page, 0)
  await openBuilder(page)
  await expect(page.getByTestId('custom-quiz-create')).toBeDisabled()
  await page.getByTestId(`custom-quiz-subject-${maths}`).click()
  await page.getByTestId(`custom-quiz-subject-${science}`).click()
  await expect(page.getByTestId(`custom-quiz-chapter-${chapter.Algebra}`)).toBeDisabled() // no questions yet
  await page.getByTestId(`custom-quiz-all-${maths}`).click()
  await expect(page.getByTestId('custom-quiz-total')).toHaveText('4 questions from 2 chapters')
  await page.getByTestId(`custom-quiz-chapter-${chapter.Fractions}`).uncheck()
  await page.getByTestId(`custom-quiz-chapter-${chapter.Heat}`).check()

  const created = page.waitForResponse(r => r.url().endsWith(`${API}/attempts`) && r.request().method() === 'POST')
  await page.getByTestId('custom-quiz-create').click()
  const quiz = await (await created).json() as CustomQuizView
  quizId = quiz.attemptId
  expect(quiz.total).toBe(4)
  expect(JSON.stringify(quiz)).not.toMatch(/correctIndex|explanation|Add one/)

  const answer = async (n: number, option: number) => {
    await page.getByTestId(`daily-quiz-dot-${n}`).click()
    await page.getByTestId(`daily-quiz-option-${option}`).click()
    await expect(page.getByTestId(`daily-quiz-dot-${n}`)).toHaveAccessibleName(/answered/)
  }
  await answer(1, 1)
  await answer(2, 0)
  // Close and come back: the answers are kept.
  await page.getByTestId('daily-quiz-exit').click()
  await expect(page.getByTestId('custom-quiz-unfinished')).toContainText('2 of 4 answered')
  await page.getByTestId('custom-quiz-continue').click()
  await answer(3, 1)
  await page.getByTestId('daily-quiz-dot-1').click()
  await page.getByTestId('daily-quiz-finish-early').click()
  await expect(page.getByTestId('daily-quiz-confirm')).toContainText('1 not answered yet')
  await page.getByTestId('daily-quiz-confirm-finish').click()

  await expect(page.getByTestId('custom-quiz-score')).toHaveText('2 / 4')
  await expect(page.getByTestId('custom-quiz-filter-right')).toContainText('2')
  await expect(page.getByTestId('daily-quiz-explanation-1')).toContainText('Add one.')
  await page.getByTestId('custom-quiz-filter-wrong').click()
  await expect(page.getByTestId('daily-quiz-review-q-2')).toContainText('Your answer')
  await expect(page.getByTestId('daily-quiz-review-q-2')).toContainText('Right answer')
  await expect(page.getByTestId('daily-quiz-review-q-1')).toHaveCount(0)
  await page.getByTestId('custom-quiz-filter-skipped').click()
  await expect(page.getByTestId('daily-quiz-review-q-4')).toContainText('Not answered')

  await page.getByTestId('custom-quiz-results-back').click()
  await page.getByTestId(`custom-quiz-review-${quizId}`).click()
  await expect(page.getByTestId('custom-quiz-score')).toHaveText('2 / 4')
})

test('a classmate can’t see it, and bad requests are refused', async ({ page }) => {
  await signIn(page, 1)
  expect((await page.request.get(`${API}/attempts/${quizId}`)).status()).toBe(404)
  expect((await page.request.post(`${API}/attempts/${quizId}/submit`)).status()).toBe(404)
  expect((await page.request.put(`${API}/attempts/${quizId}/answers`, { data: { item_id: 1, chosen_index: 1 } })).status()).toBe(404)
  const mine = await (await page.request.get(API)).json() as { history: unknown[]; unfinished: unknown }
  expect(mine.history).toEqual([])
  expect(mine.unfinished).toBeNull()
  for (const data of [{}, { chapter_ids: [] }, { chapter_ids: ['x'] }, { chapter_ids: [chapter.Heat], student_id: 1 }]) {
    expect((await page.request.post(`${API}/attempts`, { data })).status()).toBe(400)
  }
  expect((await page.request.post(`${API}/attempts`, { data: { chapter_ids: [2147483647] } })).status()).toBe(404)
  expect((await page.request.post(`${API}/attempts`, { data: { chapter_ids: [chapter.Algebra] } })).status()).toBe(409)
})

test('it fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await signIn(page, 1)
  await openBuilder(page)
  await page.getByTestId(`custom-quiz-subject-${maths}`).click()
  await page.getByTestId(`custom-quiz-all-${maths}`).click()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(await fits()).toBe(true)
  await page.getByTestId('custom-quiz-create').click()
  await expect(page.getByTestId('daily-quiz-player')).toBeVisible()
  expect(await fits()).toBe(true)
  await page.getByTestId('daily-quiz-finish-early').click()
  await page.getByTestId('daily-quiz-confirm-finish').click()
  await expect(page.getByTestId('custom-quiz-score')).toBeInViewport() // the score first, not the middle of the page
  expect(await fits()).toBe(true)
})
