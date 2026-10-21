// School Admin → WhatsApp: credit screen and online recharge (Cashfree). UI only: every API is mocked and
// Cashfree's checkout script is stubbed, so no database is touched and no real payment is made.
import { test, expect, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'

// The dev server signs with the JWT_SECRET from .env.local; read the same file so our token verifies.
try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }
const SECRET = process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production'
const ORDER = 'wa_1_mabc12_a1b2c3'

const wallet = (balance: number, alertState: string, rechargePhone: string | null = '9876543210') => ({
  month: '2026-10', balance, alertState, lowBalanceAlert: 50, inPlan: true, planCreditPerMonth: 200, rechargeFeePercent: 5, rechargePhone,
  planCreditLeft: balance > 0 ? Math.min(150, balance) : 0, paidCredit: balance > 0 ? Math.max(balance - 150, 0) : 0, planCreditExpires: '2026-10-31', spent: 12, messages: 60,
  byCategory: [
    { category: 'authentication', messages: 10, spent: 2, price: 0.2 }, { category: 'utility', messages: 50, spent: 10, price: 0.2 },
    { category: 'marketing', messages: 0, spent: 0, price: 1.2 },
  ],
  byPurpose: [{ purpose: 'login_details', messages: 50, spent: 10 }, { purpose: 'password_reset', messages: 10, spent: 2 }],
  status: { sent: 2, delivered: 50, read: 6, failed: 2, blocked: 0, queued: 0 },
  daily: [{ day: '2026-10-20', messages: 60, spent: 12 }],
  ledger: [], recent: [],
})

async function setup(page: Page, opts: { balance?: number; startError?: string; recharge?: { status: string; credit: number }; phone?: string | null } = {}) {
  const token = jwt.sign({ userId: 5, role: 'school_admin', schoolId: 1, schoolCode: 'S1', firstLogin: false, profileCompleted: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: 'wlyl-auth', value: token, url: 'http://localhost:3000' }])
  const calls: { path: string; method: string; body: unknown }[] = []
  // Catch-all first: later routes take priority in Playwright.
  await page.route('**/api/**', r => r.fulfill({ json: {} }))
  await page.route('**/api/auth/me', r => r.fulfill({ json: { role: 'school_admin', school_id: 1, school_name: 'Alpha School' } }))
  await page.route('**/api/schools/1', r => r.fulfill({ json: { id: 1, name: 'Alpha School', type: 'school', city: 'Hyderabad', country: 'India', status: 'active' } }))
  await page.route('**/api/schools/1/subscription', r => r.fulfill({ json: { tier: 'standard' } }))
  await page.route('**/api/school/enabled-features**', r => r.fulfill({ json: { enabled: ['whatsapp'] } }))
  const balance = opts.balance ?? -12.5
  await page.route('**/api/whatsapp/wallet**', r => r.fulfill({ json: wallet(balance, balance < 0 ? 'negative' : 'ok', opts.phone === undefined ? '9876543210' : opts.phone) }))
  await page.route('**/api/whatsapp/recharge**', async r => {
    const req = r.request()
    const url = new URL(req.url())
    calls.push({ path: url.pathname + url.search, method: req.method(), body: req.postData() ? JSON.parse(req.postData()!) : null })
    if (req.method() === 'POST') {
      if (opts.startError) return r.fulfill({ status: 400, json: { error: opts.startError } })
      return r.fulfill({ json: { orderId: ORDER, paymentSessionId: 'session_test_123', mode: 'sandbox', total: 2360 } })
    }
    return r.fulfill({ json: { orderId: ORDER, ...(opts.recharge ?? { status: 'paid', credit: 2000 }), total: 2360 } })
  })
  // Stub Cashfree's checkout: record what it was opened with instead of leaving the page.
  await page.route('https://sdk.cashfree.com/js/v3/cashfree.js', r => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.Cashfree = function (o) { return { checkout: function (c) { window.__cf = { mode: o.mode, session: c.paymentSessionId, target: c.redirectTarget }; return new Promise(function () {}) } } }',
  }))
  return calls
}

test.describe('School Admin — WhatsApp credit and online recharge', () => {
  test('shows the owed balance and opens Cashfree checkout: 5% fee, credit, GST', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/school-admin?tab=whatsapp')
    await expect(page.getByTestId('wa-strip-balance')).toHaveText('−₹12.50')
    await page.getByTestId('wa-tab-credit').click()
    await expect(page.getByTestId('wa-balance')).toHaveText('−₹12.50')
    await page.screenshot({ path: 'test-results/tour/s4-credit-usage.png', fullPage: true })
    await expect(page.getByTestId('wa-negative-note')).toBeVisible()
    await page.getByTestId('wa-recharge-btn').click()
    await page.getByTestId('wa-recharge-preset-2000').click()
    await expect(page.getByTestId('wa-recharge-total')).toHaveText('₹2,360.00')
    await expect(page.getByTestId('wa-recharge-fee')).toHaveText('−₹100.00')
    await expect(page.getByTestId('wa-recharge-credit')).toHaveText('₹1,900.00')
    await expect(page.getByTestId('wa-recharge-after')).toContainText('₹1,887.50')
    await expect(page.getByTestId('wa-recharge-terms')).toContainText('refundable only if your school')
    await expect(page.getByTestId('wa-recharge-after')).toContainText('clears ₹12.50 owed')
    await page.screenshot({ path: 'test-results/tour/s5-recharge-dialog.png', fullPage: true })
    await page.getByTestId('wa-recharge-pay').click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __cf?: unknown }).__cf)).toEqual({ mode: 'sandbox', session: 'session_test_123', target: '_self' })
    expect(calls.find(c => c.method === 'POST')?.body).toEqual({ amount: 2000, phone: '9876543210' })
  })

  test('the receipt mobile is required: empty or invalid blocks Pay; a pasted +91 number is cleaned', async ({ page }) => {
    const calls = await setup(page, { phone: null })
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-recharge-btn').click()
    await expect(page.getByTestId('wa-recharge-phone')).toHaveValue('')
    await expect(page.getByTestId('wa-recharge-pay')).toBeDisabled()
    await page.getByTestId('wa-recharge-phone').fill('12345')
    await expect(page.getByTestId('wa-recharge-phone-invalid')).toBeVisible()
    await expect(page.getByTestId('wa-recharge-pay')).toBeDisabled()
    await page.getByTestId('wa-recharge-phone').fill('+91 98765-11111')
    await expect(page.getByTestId('wa-recharge-phone')).toHaveValue('9876511111')
    await page.getByTestId('wa-recharge-pay').click()
    await expect.poll(() => calls.find(c => c.method === 'POST')?.body).toEqual({ amount: 1000, phone: '9876511111' })
  })

  test('amounts outside ₹100 – ₹1,00,000 cannot be paid', async ({ page }) => {
    await setup(page)
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-recharge-btn').click()
    await page.getByTestId('wa-recharge-amount').fill('50')
    await expect(page.getByTestId('wa-recharge-invalid')).toBeVisible()
    await expect(page.getByTestId('wa-recharge-pay')).toBeDisabled()
    await page.getByTestId('wa-recharge-amount').fill('250')
    await expect(page.getByTestId('wa-recharge-total')).toHaveText('₹295.00')
    await expect(page.getByTestId('wa-recharge-pay')).toBeEnabled()
  })

  test('a server refusal is shown and nothing opens', async ({ page }) => {
    await setup(page, { startError: 'Online recharge is not set up yet. Please contact WLYL support.' })
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-recharge-btn').click()
    await page.getByTestId('wa-recharge-pay').click()
    await expect(page.getByTestId('wa-recharge-error')).toContainText('not set up yet')
    expect(await page.evaluate(() => (window as unknown as { __cf?: unknown }).__cf)).toBeUndefined()
  })

  test('back from Cashfree: paid recharge is confirmed and the order param is removed', async ({ page }) => {
    const calls = await setup(page, { balance: 1987.5 })
    await page.goto(`/school-admin?tab=whatsapp&recharge_order=${ORDER}`)
    await expect(page.getByTestId('wa-recharge-outcome-paid')).toContainText('₹2,000.00 has been added')
    await expect(page.getByTestId('wa-split')).toContainText('₹150.00 plan credit — used first, expires 31 Oct')
    await expect(page.getByTestId('wa-split')).toContainText('₹1,837.50 paid credit — never expires')
    await page.screenshot({ path: 'test-results/tour/s6-payment-received.png', fullPage: true })
    expect(calls.some(c => c.method === 'GET' && c.path.includes(`order_id=${ORDER}`))).toBe(true)
    await expect(page).not.toHaveURL(/recharge_order=/)
    await expect(page).toHaveURL(/tab=whatsapp/)
  })

  test('back from Cashfree: payment still pending says not to pay again', async ({ page }) => {
    await setup(page, { recharge: { status: 'created', credit: 2000 } })
    await page.goto(`/school-admin?tab=whatsapp&recharge_order=${ORDER}`)
    await expect(page.getByTestId('wa-recharge-outcome-created')).toContainText('no need to pay again')
  })
})
