// Infi the owl and the celebrations on the student website (#642).
//
// It seeds its own school and student straight into the database, so it only runs against a throwaway LOCAL database
// (see student-games.spec.ts for the command). The quiz and birthday replies are stubbed: what is under test is how
// the screens react to a win, not the scoring.
import { test, expect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const ROLL = `e2e-infi-${RUN}`
let pool: Pool

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Infi School ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  for (const key of ['student-portal', 'daily-quiz']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [school, key])
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '6', 'A')`, [school])
  await pool.query(
    `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, 'Infi Test', '6', 'A', $2, 7, $3, TRUE, '2014-05-01', 'active')`, [school, ROLL, hash])
})
test.afterAll(async () => { await pool?.end() })

async function openPortal(page: Page, tab: string) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: ROLL, password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
  await page.goto(`/student?tab=${tab}`)
}

const confetti = (page: Page) => page.locator('body > canvas')

/** A two-question quiz that comes back with this many right. */
async function takeQuiz(page: Page, correct: number) {
  const date = new Date().toISOString().slice(0, 10)
  const closesAt = new Date(Date.now() + 3_600_000).toISOString()
  const question = (n: number) => ({ itemId: n, position: n, subject: 'Science', topic: null, stem: `Question ${n}`, options: ['One', 'Two', 'Three', 'Four'], language: 'english', chosenIndex: null })
  const attempt = { attemptId: 1, quizId: 1, date, status: 'in_progress', isLate: false, closesAt, answersVisible: false, correct: null, total: 2, questions: [question(1), question(2)] }
  await page.route('**/api/student/quiz/today', r => r.fulfill({ json: {
    studentName: 'Infi Test', today: date, status: 'ready', opensAt: null, closesAt, late: [], recent: [],
    quiz: { quizId: 1, date, opensAt: date, closesAt, phase: 'open', subjects: ['Science'], attempt: null, canStartLate: false },
  } }))
  await page.route('**/api/student/quiz/attempts', r => r.fulfill({ json: attempt }))
  await page.route('**/api/student/quiz/attempts/1/answers', r => r.fulfill({ json: { ok: true } }))
  await page.route('**/api/student/quiz/attempts/1/submit', r => r.fulfill({ json: { completed: true } }))
  await page.route('**/api/student/quiz/attempts/1', r => r.fulfill({ json: { ...attempt, status: 'submitted', answersVisible: true, correct } }))

  await openPortal(page, 'daily-quiz')
  await page.getByTestId('daily-quiz-start').click()
  await page.getByTestId('daily-quiz-option-0').click()
  await expect(page.getByTestId('daily-quiz-stem')).toHaveText('Question 2')
  await page.getByTestId('daily-quiz-option-0').click()
  await page.getByTestId('daily-quiz-finish').click()
  return page.getByTestId('daily-quiz-completed').getByTestId('infi')
}

test('Infi waves on the sign-in page and hides both eyes while a password is typed', async ({ page }) => {
  await page.goto('/student/login')
  const infi = page.locator('.auth-form-frame').getByTestId('infi')
  await expect(infi).toHaveAttribute('data-mood', 'wave')
  await page.getByTestId('auth-password-input').focus()
  await expect(infi).toHaveAttribute('data-mood', 'shy')
  await page.getByTestId('auth-password-input').blur()
  await expect(infi).toHaveAttribute('data-mood', 'wave')
})

test('other sign-in pages have no Infi', async ({ page }) => {
  for (const url of ['/teacher/login', '/parent/login']) {
    await page.goto(url)
    await expect(page.locator('.auth-form-frame')).toBeVisible()
    await expect(page.getByTestId('infi')).toHaveCount(0)
  }
})

test('Infi greets on the home page and says something new on a tap', async ({ page }) => {
  await openPortal(page, 'dashboard')
  await expect(page.getByTestId('student-infi-says')).toContainText('Ready to make today count?')
  await page.getByTestId('student-infi').click()
  await expect(page.getByTestId('student-infi-says')).toContainText('I’m Infi')
})

test('a birthday wish is celebrated', async ({ page }) => {
  await page.route('**/api/student/class-circle', r => r.fulfill({ json: { posts: [{ id: 9, personId: 5, personName: 'Diya Reddy', isOwnPost: false, wishes: [], wishedByMe: false }] } }))
  await page.route('**/api/student/class-circle/wish', r => r.fulfill({ json: { ok: true } }))
  await openPortal(page, 'class-circle')
  await page.getByTestId('birthday-card-9').click()
  await page.getByTestId('wish-btn-9').click()
  await expect(page.getByTestId('infi-celebration')).toContainText('Your wish is on its way!')
  await expect(confetti(page)).toHaveCount(1)
  await expect(page.getByTestId('infi-celebration')).toHaveCount(0)
})

test('half right or more: Infi cheers with confetti', async ({ page }) => {
  await expect(await takeQuiz(page, 1)).toHaveAttribute('data-mood', 'cheer')
  await expect(confetti(page)).toHaveCount(1)
})

test('below half: Infi smiles, without confetti', async ({ page }) => {
  await expect(await takeQuiz(page, 0)).toHaveAttribute('data-mood', 'happy')
  await expect(confetti(page)).toHaveCount(0)
})

test('reduced motion: Infi stands still and there is no confetti', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const infi = await takeQuiz(page, 2)
  await expect(infi).toHaveAttribute('data-mood', 'cheer')
  expect(await infi.locator('.infi-body').evaluate(el => getComputedStyle(el).animationName)).toBe('none')
  await expect(confetti(page)).toHaveCount(0)
})
