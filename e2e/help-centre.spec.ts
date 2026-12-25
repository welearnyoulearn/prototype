// End to end: the Help Centre (#590).
//
//   platform admin writes a guide as a draft → it is not on /help → publishes it → anyone (no login) finds it by
//   plain wording, opens it and says it helped → the admin sees the search, a no-result search and the 👍.
//
// It seeds a platform admin straight into the database, so it only runs against a throwaway LOCAL database:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_help_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/help-centre.spec.ts
// The app under test must use the same database.
import { test, expect as baseExpect } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const expect = baseExpect.configure({ timeout: 30_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const email = `e2e-help-${RUN}@test.invalid`
const slug = `e2e-guide-${RUN}`
const word = `zorbify${RUN}` // a made-up word only this guide's keywords contain
let pool: Pool

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  await pool.query(
    `INSERT INTO users (email, school_code, password_hash, role, platform_role, first_login, profile_completed, status, full_name)
     VALUES ($1, $2, $3, 'platform_admin', 'founder', FALSE, TRUE, 'active', 'E2E help')`,
    [email, `E2E-help-${RUN}`, await bcrypt.hash(PASSWORD, 10)])
})

test.afterAll(async () => {
  await pool?.query(`DELETE FROM help_guides WHERE slug = $1`, [slug])
  await pool?.query(`DELETE FROM help_searches WHERE query LIKE $1`, [`%${RUN}%`])
  await pool?.query(`DELETE FROM users WHERE email = $1`, [email])
  await pool?.end()
})

test('platform admin writes a draft guide, then publishes it', async ({ page }) => {
  expect((await page.request.post('/api/auth/login', { data: { email, password: PASSWORD } })).status()).toBe(200)
  await page.goto('/platform-admin/help')
  await page.getByTestId('help-admin-new').click()
  await page.getByTestId('help-admin-title').fill(`E2E guide ${RUN}`)
  await page.getByTestId('help-admin-slug').fill(slug)
  await page.getByTestId('help-admin-summary').fill('Do the e2e thing.')
  await page.getByTestId('help-admin-keywords').fill(`${word} not working`)
  await page.getByTestId('help-admin-step-text-0').fill('Open the first screen.')
  await page.getByTestId('help-admin-step-add').click()
  await page.getByTestId('help-admin-step-text-1').fill('Press the second button.')
  await page.getByTestId('help-admin-save').click()
  await expect(page.getByTestId(`help-admin-row-${slug}`)).toContainText('Draft')

  // A draft is not public.
  expect((await page.request.get(`/help/${slug}`)).status()).toBe(404)

  await page.getByTestId(`help-admin-edit-${slug}`).click()
  await page.getByTestId('help-admin-published').check()
  await page.getByTestId('help-admin-save').click()
  await expect(page.getByTestId(`help-admin-row-${slug}`)).not.toContainText('Draft')
})

test('anyone finds the guide by plain wording and says it helped', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage() // no cookies: a visitor who is not signed in
  await page.goto('/help')
  await expect(page.getByTestId('help-popular')).toBeVisible()

  await page.getByTestId('help-search-input').fill(`my ${word} is not working`)
  await expect(page.getByTestId(`help-guide-${slug}`)).toBeVisible()
  await page.waitForTimeout(2000) // the search is logged after a 1.5 s pause
  await page.getByTestId(`help-guide-${slug}`).click()
  await expect(page.getByTestId('help-steps').locator('li')).toHaveCount(2)
  await page.getByTestId('help-feedback-yes').click()
  await expect(page.getByTestId('help-feedback-thanks')).toBeVisible()

  await page.getByTestId('help-back').click()
  await page.getByTestId('help-search-input').fill(`qwxv${RUN}`)
  await expect(page.getByTestId('help-no-results')).toBeVisible()
  // Ask with nothing to answer from never shows an invented answer: it falls back to the search.
  await page.getByTestId('help-ask-button').click()
  await expect(page.getByTestId('help-ask-fallback')).toBeVisible()
  await page.waitForTimeout(2000) // the search is logged after a 1.5 s pause
})

test('wiki navigation: role page, sidebar and header search', async ({ page }) => {
  await page.goto('/help')
  await page.getByTestId('help-role-teacher').click()
  await expect(page.getByTestId('help-role-page-teacher')).toBeVisible()
  await expect(page.getByTestId('help-guide-teacher-mark-attendance')).toBeVisible()
  await page.getByTestId('help-nav-fee-setup-fee-plan').click()
  await expect(page.getByTestId('help-nav-fee-setup-fee-plan')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('help-toc')).toBeVisible()
  await page.getByTestId('help-header-search').fill('forgot password')
  await page.getByTestId('help-header-search').press('Enter')
  await expect(page).toHaveURL(/\/help\?q=forgot%20password$/)
  await expect(page.getByTestId('help-results')).toContainText('reset a forgotten password')
  expect((await page.request.get('/help/for/nobody')).status()).toBe(404)
})

test('the admin report shows the searches and the vote', async ({ page }) => {
  expect((await page.request.post('/api/auth/login', { data: { email, password: PASSWORD } })).status()).toBe(200)
  await page.goto('/platform-admin/help')
  await expect(page.getByTestId('help-admin-top-searches')).toContainText(word)
  await expect(page.getByTestId('help-admin-no-results')).toContainText(`qwxv${RUN}`)
  await expect(page.getByTestId(`help-admin-row-${slug}`)).toContainText('👍 1')
})

test('public endpoints reject bad input and unknown guides', async ({ request }) => {
  expect((await request.post('/api/help/feedback', { data: { slug } })).status()).toBe(400)
  expect((await request.post('/api/help/feedback', { data: { slug: `no-such-guide-${RUN}`, helpful: true } })).status()).toBe(404)
  expect((await request.post('/api/help/ask', { data: { q: 'x' } })).status()).toBe(400)
  expect((await request.post('/api/help/search-log', { data: { q: 'x', results: 0 } })).status()).toBe(400)
  expect((await request.get('/api/platform/help')).status()).toBe(401)
  expect((await request.get('/help/no-such-guide-x')).status()).toBe(404)
})
