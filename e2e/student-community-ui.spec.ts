// End to end (browser): Student Community web pages (#584).
//
//   compose shows the live block message for a phone number · a learning post appears in the feed · open a doubt,
//   reply, mark the best answer · the friends page shows a suggestion · ?skin=app&embed=1 drops the portal chrome
//   and keeps the query on links · the platform moderation queue lists a reported post.
//
// Like e2e/student-community.spec.ts it seeds straight into a throwaway LOCAL database and refuses anything else:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_community_e2e PLAYWRIGHT_BASE_URL=http://localhost:3410 \
//     npx playwright test e2e/student-community-ui.spec.ts
// Set COMMUNITY_SHOTS=<dir> to also save the review screenshots there.
import { test, expect as baseExpect, request, type APIRequestContext, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const expect = baseExpect.configure({ timeout: 30_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.COMMUNITY_SHOTS
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const API = '/api/student/community'
let pool: Pool
const ids: Record<string, number> = {}
let other: APIRequestContext // a2, a classmate who answers
let doubtId = 0

async function student(key: string, schoolId: number, name: string, grade: string, hash: string) {
  ids[key] = (await pool.query<{ id: number }>(
    `INSERT INTO students (school_id, name, grade, section, roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, $2, $3, 'A', $4, $5, TRUE, '2013-05-01', 'active') RETURNING id`, [schoolId, name, grade, `e2e-cui-${key}-${RUN}`, hash])).rows[0].id
}

async function signIn(page: Page, key: string) {
  const res = await page.context().request.post(`${BASE_URL}/api/student/auth/login`, { data: { rollNumber: `e2e-cui-${key}-${RUN}`, password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
}

const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Warangal') RETURNING id`, [`E2E Community UI ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  for (const key of ['student-portal', 'parent-portal', 'student-community']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [school, key])
  }
  await student('a1', school, 'Asha Rao', '7', hash)
  await student('a2', school, 'Arjun Das', '8', hash)
  await pool.query(
    `INSERT INTO users (email, school_code, password_hash, role, first_login, profile_completed, status, full_name)
     VALUES ($1, $2, $3, 'platform_admin', FALSE, TRUE, 'active', 'E2E platform')`,
    [`e2e-cui-platform-${RUN}@test.invalid`, `E2E-cui-platform-${RUN}`, hash])
  other = await request.newContext({ baseURL: BASE_URL })
  expect((await other.post('/api/student/auth/login', { data: { rollNumber: `e2e-cui-a2-${RUN}`, password: PASSWORD } })).status()).toBe(200)
  // a2 is active in Science this month, so a1 gets them as a suggestion once a1 posts about Science.
  expect((await other.post(`${API}/posts`, { data: { kind: 'discussion', subject: 'Science', body: 'Which planet has the most moons? I read it is Saturn now.', audience: 'all' } })).status()).toBe(201)
})

test.afterAll(async () => { await other?.dispose(); await pool?.end() })

test('compose shows the block message for a phone number and posts a learning', async ({ page }) => {
  await signIn(page, 'a1')
  await page.goto('/student/community')
  await expect(page.getByTestId('community-feed')).toBeVisible()
  await page.getByTestId('community-compose-open').click()
  await page.getByTestId('community-compose-subject').fill('Science')
  await page.getByTestId('community-compose-body').fill('call me on 98765 43210')
  await expect(page.getByTestId('community-compose-verdict')).toContainText('Keep your details private')
  await expect(page.getByTestId('community-compose-submit')).toBeDisabled()

  const body = `Plants make food in their leaves using sunlight ${RUN}`
  await page.getByTestId('community-compose-body').fill(body)
  await expect(page.getByTestId('community-compose-verdict')).toHaveText('')
  await page.getByTestId('community-compose-submit').click()
  await expect(page.getByTestId('community-compose')).toBeHidden()
  await expect(page.getByTestId('community-feed')).toContainText(body)
  await page.reload()
  await expect(page.getByTestId('community-feed')).toContainText(body)
  await shot(page, '1-feed-web')
})

test('open a doubt, reply and mark the best answer', async ({ page }) => {
  await signIn(page, 'a1')
  const res = await page.context().request.post(`${BASE_URL}${API}/posts`, { data: { kind: 'doubt', subject: 'Maths', body: 'Why is any number to the power zero equal to one?', audience: 'all' } })
  expect(res.status()).toBe(201)
  doubtId = (await res.json() as { post: { id: number } }).post.id
  // The AI first answer is written in the background when a model is configured; set one so the card shows.
  await pool.query(`UPDATE community_posts SET ai_answer = $2 WHERE id = $1`, [doubtId, 'Dividing powers subtracts exponents: 2³ ÷ 2³ = 2⁰, and any number divided by itself is 1.'])
  const answer = await other.post(`${API}/posts/${doubtId}/comments`, { data: { body: 'Because 5 squared divided by 5 squared is 5 to the zero, and that is 1.' } })
  expect(answer.status()).toBe(201)
  const answerId = (await answer.json() as { comment: { id: number } }).comment.id

  await page.goto('/student/community')
  await page.getByTestId(`community-post-open-${doubtId}`).click()
  await expect(page).toHaveURL(new RegExp(`/student/community/posts/${doubtId}`))
  await expect(page.getByTestId('community-ai-answer')).toContainText('AI')
  await page.getByTestId('community-reply-body').fill('Thank you, that makes sense!')
  await page.getByTestId('community-reply-submit').click()
  await expect(page.getByText('Thank you, that makes sense!')).toBeVisible()
  await page.getByTestId(`community-mark-best-${answerId}`).click()
  await expect(page.getByTestId(`community-best-${answerId}`)).toBeVisible()
  await page.reload()
  await expect(page.getByTestId(`community-best-${answerId}`)).toBeVisible()
  await shot(page, '3-post-detail')
})

test('the friends page shows a suggestion', async ({ page }) => {
  await signIn(page, 'a1')
  await page.goto('/student/community/friends')
  await expect(page.getByTestId(`community-suggestion-${ids.a2}`)).toContainText('Arjun D.')
  await expect(page.getByTestId(`community-suggestion-${ids.a2}`)).toContainText('Also asks about')
  await expect(page.getByTestId('community-no-parent')).toBeVisible()
  await shot(page, '4-friends')
})

test('?skin=app&embed=1 hides the portal chrome and keeps the query on links', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'a1')
  await page.goto('/student/community?skin=app&embed=1')
  await expect(page.getByTestId('community-feed')).toBeVisible()
  await expect(page.getByTestId('community-root')).toHaveAttribute('data-skin', 'app')
  await expect(page.getByTestId('community-back')).toHaveCount(0)
  await expect(page.getByText('Back to my portal')).toHaveCount(0)
  await expect(page.getByTestId('community-friends-link')).toHaveAttribute('href', '/student/community/friends?skin=app&embed=1')
  await shot(page, '2-feed-app-embed-390')
  await page.getByTestId(`community-post-open-${doubtId}`).click()
  await expect(page).toHaveURL(/skin=app&embed=1/)
  await expect(page.getByTestId('community-root')).toHaveAttribute('data-skin', 'app')
})

test('the platform moderation queue lists a reported post', async ({ page }) => {
  expect((await other.post(`${API}/report`, { data: { targetType: 'post', targetId: doubtId, reason: 'Not about learning' } })).status()).toBe(201)
  const login = await page.context().request.post(`${BASE_URL}/api/auth/login`, { data: { email: `e2e-cui-platform-${RUN}@test.invalid`, password: PASSWORD } })
  expect(login.status(), await login.text()).toBe(200)
  await page.goto('/platform-admin/community')
  const item = page.getByTestId(`community-mod-item-post-${doubtId}`)
  await expect(item).toContainText('Not about learning')
  await expect(page.getByTestId(`community-mod-flag-post-${doubtId}`)).toHaveText('reported')
  await shot(page, '5-platform-moderation')
  await page.getByTestId(`community-mod-restore-post-${doubtId}`).click()
  await expect(item).toHaveCount(0)
})
