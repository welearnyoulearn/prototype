// Platform Admin → Add School wizard with plan and payment (DOCS/PAYMENTS-WORKFLOW.md §2.5). UI only: every
// API is mocked — no database, no WhatsApp, no payment.
import { test, expect, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'

try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }
const SECRET = process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production'

const plans = [
  { tier: 'basic', name: 'Basic', description: '', monthly: 500, yearly: 5000, staffLimit: 2, schools: 0, shownOnWebsite: true, retired: false },
  { tier: 'standard', name: 'Standard', description: '', monthly: 1000, yearly: 10000, staffLimit: 5, schools: 0, shownOnWebsite: true, retired: false },
]
const status = (over: Record<string, unknown>) => ({
  billId: 9, number: 'PR-2026-9', isRequest: true, total: 10620, paid: 0, status: 'due', payUrl: 'https://app.example/pay/AbCdEfGhIjKlMnOpQrStUvWxYz012345',
  invoiceUrl: 'https://app.example/api/pay/AbCdEfGhIjKlMnOpQrStUvWxYz012345/invoice', linkSentAt: '2026-10-22T06:00:00Z',
  linkMessage: { status: 'delivered', failureReason: null }, receiptMessage: null, lastAttempt: null, active: false, welcomeSent: false, ...over,
})

async function setup(page: Page) {
  const token = jwt.sign({ userId: 1, role: 'platform_admin', firstLogin: false, profileCompleted: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: 'wlyl-platform', value: token, url: 'http://localhost:3000' }])
  const posts: { url: string; body: unknown }[] = []
  let paid = false
  await page.route('**/api/**', r => r.fulfill({ json: {} }))
  await page.route('**/api/schools?**', r => r.fulfill({ json: [] }))
  await page.route('**/api/platform/plans', r => r.fulfill({ json: plans }))
  await page.route('**/api/platform/stats', r => r.fulfill({ json: {
    schools: { total: 0, active: 0, inactive: 0, deleted: 0 }, teachers: { total: 0 }, students: { total: 0 },
    subscriptions: { basic: 0, standard: 0, premium: 0, none: 0 }, growth: { this_month: 0, last_month: 0 },
  } }))
  await page.route('**/api/platform/admins', r => r.fulfill({ json: [] }))
  await page.route('**/api/schools', async r => {
    if (r.request().method() !== 'POST') return r.fulfill({ json: [] })
    posts.push({ url: '/api/schools', body: JSON.parse(r.request().postData() ?? 'null') })
    return r.fulfill({ status: 201, json: { id: 42, name: 'Greenwood High', email: 'asha@greenwood.in', setup_email_sent: false, bill_id: 9, quote: { total: 10620 } } })
  })
  await page.route('**/api/platform/schools/42/onboarding', r => r.fulfill({ json: { status: paid
    ? status({ active: true, isRequest: false, number: 'WLYL-P-2026-9', paid: 10620, status: 'paid', payUrl: null, receiptMessage: { status: 'sent', failureReason: null }, welcomeSent: true, lastAttempt: { status: 'paid', createdAt: '2026-10-22T06:02:00Z' } })
    : status({}) } }))
  await page.route('**/api/platform/billing/9', async r => { posts.push({ url: '/api/platform/billing/9', body: JSON.parse(r.request().postData() ?? 'null') }); return r.fulfill({ json: { whatsapp: 'sent', email: true } }) })
  return { posts, pay: () => { paid = true } }
}

test('Add School: school → admin → plan → discount → review → send → live status turns green when paid', async ({ page }) => {
  const h = await setup(page)
  await page.goto('/platform-admin')
  await page.getByRole('button', { name: /Add School/ }).first().click()
  const w = page.getByTestId('add-school-wizard')
  await expect(w).toBeVisible()

  await page.getByTestId('wizard-next').click()
  await expect(page.getByTestId('wizard-error')).toContainText('school name')
  await page.getByTestId('wizard-name').fill('Greenwood High')
  await page.getByTestId('wizard-city').fill('Hyderabad')
  await page.getByTestId('wizard-address').fill('1 MG Road, Hyderabad 500001')
  await page.getByTestId('wizard-next').click()

  await page.getByTestId('wizard-admin-name').fill('Asha')
  await page.getByTestId('wizard-email').fill('asha@greenwood.in')
  await page.getByTestId('wizard-phone').fill('12345')
  await page.getByTestId('wizard-next').click()
  await expect(page.getByTestId('wizard-error')).toContainText('WhatsApp mobile')
  await page.getByTestId('wizard-phone').fill('98765 43210')
  await page.getByTestId('wizard-next').click()

  await page.getByTestId('wizard-plan-standard').click()
  await expect(page.getByTestId('wizard-total')).toContainText('₹11,800.00')
  await page.getByTestId('wizard-next').click()

  await page.getByTestId('wizard-discount-percent').click()
  await page.getByTestId('wizard-discount-value').fill('10')
  await page.getByTestId('wizard-next').click()
  await expect(page.getByTestId('wizard-error')).toContainText('reason')
  await page.getByTestId('wizard-discount-reason').fill('Launch offer')
  await expect(page.getByTestId('wizard-total')).toContainText('₹10,620.00')
  await expect(page.getByTestId('wizard-summary')).toContainText('Renews at list price')
  await page.getByTestId('wizard-next').click()

  await expect(page.getByTestId('wizard-wa-preview')).toContainText('₹10,620.00')
  await page.screenshot({ path: 'test-results/tour/o1-wizard-review.png', fullPage: true })
  await page.getByTestId('wizard-send').click()

  await expect(page.getByTestId('wizard-live')).toBeVisible()
  await expect(page.getByTestId('wizard-live-banner')).toContainText('Waiting for payment of ₹10,620.00')
  await expect(page.getByTestId('wizard-live-link')).toContainText('WhatsApp: Delivered')
  await page.screenshot({ path: 'test-results/tour/o2-live-waiting.png', fullPage: true })
  expect(h.posts[0].body).toMatchObject({
    name: 'Greenwood High', email: 'asha@greenwood.in', phone: '9876543210', admin_name: 'Asha',
    plan: { tier: 'standard', billingPeriod: 'yearly', discount: { type: 'percent', value: 10, reason: 'Launch offer', renews: false } },
  })

  await page.getByTestId('wizard-live-resend').click()
  await expect(page.getByText('Sent again — WhatsApp: sent')).toBeVisible()
  expect(h.posts[1]).toEqual({ url: '/api/platform/billing/9', body: { action: 'send_link' } })

  h.pay()
  await expect(page.getByTestId('wizard-live-banner')).toContainText('Paid and verified', { timeout: 15000 })
  await expect(page.getByTestId('wizard-live-active')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('wizard-live-sent')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('wizard-live-invoice')).toHaveText('View tax invoice (PDF)')
  await page.screenshot({ path: 'test-results/tour/o3-live-paid.png', fullPage: true })
})

test('No plan yet: plain create, nothing to pay', async ({ page }) => {
  const h = await setup(page)
  await page.route('**/api/schools', async r => {
    if (r.request().method() !== 'POST') return r.fulfill({ json: [] })
    h.posts.push({ url: '/api/schools', body: JSON.parse(r.request().postData() ?? 'null') })
    return r.fulfill({ status: 201, json: { id: 43, name: 'Free School', email: 'a@f.in', setup_email_sent: true, bill_id: null } })
  })
  await page.goto('/platform-admin')
  await page.getByRole('button', { name: /Add School/ }).first().click()
  await page.getByTestId('wizard-name').fill('Free School'); await page.getByTestId('wizard-city').fill('Pune'); await page.getByTestId('wizard-address').fill('Somewhere 1')
  await page.getByTestId('wizard-next').click()
  await page.getByTestId('wizard-admin-name').fill('Ravi'); await page.getByTestId('wizard-email').fill('a@f.in'); await page.getByTestId('wizard-phone').fill('9123456789')
  await page.getByTestId('wizard-next').click()
  await page.getByTestId('wizard-plan-none').click()
  await page.getByTestId('wizard-next').click()
  await page.getByTestId('wizard-next').click()
  await expect(page.getByTestId('wizard-send')).toHaveText('Create school')
  await page.getByTestId('wizard-send').click()
  await expect(page.getByTestId('add-school-wizard')).toHaveCount(0)
  expect((h.posts[0].body as { plan?: unknown }).plan).toBeUndefined()
})
