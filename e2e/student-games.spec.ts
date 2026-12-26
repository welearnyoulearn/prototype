// End to end: student memory games (#582) with a real student login.
//
//   the games list shows the five memory games → open Glimpse → Classic → tap tiles until the run ends →
//   the result screen shows and the score was POSTed to /api/student/games/results.
//
// It seeds its own school and student straight into the database, so it only runs against a throwaway LOCAL
// database and refuses anything else:
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55444/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/student-games.spec.ts
// The app under test must use the same database.
import { test, expect as baseExpect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

// In dev mode every route compiles on its first request (often 5-10 s), so assertions wait up to 30 s.
const expect = baseExpect.configure({ timeout: 30_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const ROLL = `e2e-games-${RUN}`
let pool: Pool

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Games School ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  for (const key of ['student-portal', 'student-games']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [school, key])
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '6', 'A')`, [school])
  await pool.query(
    `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, 'Games Test', '6', 'A', $2, 7, $3, TRUE, '2014-05-01', 'active')`, [school, ROLL, hash])
})

test.afterAll(async () => { await pool?.end() })

async function login(page: Page) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: ROLL, password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
}

test('the games list shows the five memory games', async ({ page }) => {
  await login(page)
  await page.goto('/student/games')
  for (const key of ['flip-pairs', 'echo', 'glimpse', 'number-recall', 'odd-shade']) {
    await expect(page.getByTestId(`games-card-${key}`)).toBeVisible({ timeout: 90_000 })
  }
  await expect(page.locator('[data-testid^="games-card-"]')).toHaveCount(5)
})

test('a Classic Glimpse run ends on the result screen and saves the score', async ({ page }) => {
  await login(page)
  await page.goto('/student/games/glimpse')
  await page.getByTestId('game-start-classic').click({ timeout: 90_000 })

  const saved = page.waitForResponse(r => r.url().endsWith('/api/student/games/results') && r.request().method() === 'POST', { timeout: 150_000 })
  // Tap every tile, round after round: wrong taps use up each round's misses, three failed rounds end the run.
  const result = page.getByTestId('game-result')
  const tiles = page.getByRole('group', { name: 'Tile grid' }).getByRole('button')
  while (!(await result.isVisible())) {
    const n = await tiles.count()
    for (let i = 0; i < n && !(await result.isVisible()); i++) {
      await tiles.nth(i).click({ timeout: 1_000 }).catch(() => {})
    }
    await page.waitForTimeout(300)
  }

  const res = await saved
  expect(res.status()).toBe(201)
  const body = res.request().postDataJSON() as { gameKey: string; mode: string; score: number }
  expect(body).toMatchObject({ gameKey: 'glimpse', mode: 'classic' })
  await expect(page.getByTestId('game-result-score')).toHaveText(String(body.score))
  await expect(page.getByTestId('game-new-best')).toBeVisible()
})

test('a daily played offline in the Student app syncs on the day it was played (#586)', async ({ page }) => {
  await login(page)
  const save = (body: object) => page.request.post('/api/student/games/results', { data: { gameKey: 'echo', mode: 'daily', score: 40, level: 3, durationMs: 9000, ...body } })
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  expect((await save({ playedAt: yesterday })).status()).toBe(201)
  // Yesterday's daily doesn't use up today's.
  let games = (await (await page.request.get('/api/student/games')).json()) as { games: { key: string; best: number; dailyDone: boolean }[] }
  expect(games.games.find(g => g.key === 'echo')).toMatchObject({ best: 40, dailyDone: false })
  const again = await save({ playedAt: yesterday })
  expect(again.status()).toBe(409)
  expect(await again.json()).toMatchObject({ code: 'DAILY_DONE' })
  expect((await save({ playedAt: new Date().toISOString(), score: 55 })).status()).toBe(201)
  games = (await (await page.request.get('/api/student/games')).json()) as typeof games
  expect(games.games.find(g => g.key === 'echo')).toMatchObject({ best: 55, dailyDone: true })
  expect((await save({ playedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() })).status()).toBe(400)
  expect((await save({ playedAt: new Date(Date.now() + 86_400_000).toISOString() })).status()).toBe(400)
})
