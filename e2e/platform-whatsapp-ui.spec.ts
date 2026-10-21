// Platform Admin → WhatsApp credits. UI only: the API is mocked, so no database is touched.
// The page gate (proxy.ts) only checks the cookie's signature, so a locally signed token is enough.
import { test, expect, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'

// The dev server signs with the JWT_SECRET from .env.local; read the same file so our token verifies.
try { process.loadEnvFile('.env.local') } catch { /* no .env.local — fall back to the dev default */ }
const SECRET = process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production'

const zero = { messages: 0, spent: 0 }
const school = (id: number, name: string, over: Record<string, unknown>) => ({
  schoolId: id, schoolName: name, schoolCode: `S${id}`, tier: 'standard', balance: 120, alertState: 'ok', messages: 0, spent: 0,
  ourCost: 0, byCategory: { authentication: zero, utility: zero, marketing: zero }, lastRechargeAt: null, deactivated: false, ...over,
})
const overview = {
  month: '2026-10',
  totals: { schools: 3, messages: 340, spent: 68, ourCost: 44.2, margin: 23.8, credit: 120, planCredit: 50, owed: 4.2, negativeSchools: 1, lowSchools: 1 },
  byCategory: [
    { category: 'authentication', messages: 40, spent: 8, ourCost: 5.2 },
    { category: 'utility', messages: 290, spent: 58, ourCost: 37.7 },
    { category: 'marketing', messages: 10, spent: 2, ourCost: 1.3 },
  ],
  daily: [{ day: '2026-10-18', messages: 120, spent: 24 }, { day: '2026-10-19', messages: 100, spent: 20 }, { day: '2026-10-20', messages: 120, spent: 24 }],
  rates: { authentication: { ourCost: 0.13, price: 0.2 }, utility: { ourCost: 0.13, price: 0.2 }, marketing: { ourCost: 0.9, price: 1.2 } },
  recharges: {
    paidCount: 1, amount: 1000, fee: 50, feePercent: 5, credit: 950, gst: 180, collected: 1180, pendingCount: 1,
    recent: [
      { orderId: 'wa_2_mabc12_a1b2c3', schoolId: 2, schoolName: 'Beta Public School', amount: 500, fee: 25, credit: 475, total: 590, status: 'created', paymentId: null, method: null, failureReason: null, createdBy: 'Principal B', createdAt: '2026-10-20T06:00:00Z', paidAt: null },
      { orderId: 'wa_1_mabc11_d4e5f6', schoolId: 1, schoolName: 'Alpha School', amount: 1000, fee: 50, credit: 950, total: 1180, status: 'paid', paymentId: '98765', method: 'upi', failureReason: null, createdBy: 'Admin A', createdAt: '2026-10-02T05:00:00Z', paidAt: '2026-10-02T05:01:00Z' },
    ],
  },
  grants: [{ tier: 'basic', monthlyCredit: 0 }, { tier: 'standard', monthlyCredit: 200 }, { tier: 'premium', monthlyCredit: 1000 }],
  schools: [
    school(1, 'Alpha School', { balance: 150, messages: 200, spent: 40, lastRechargeAt: '2026-10-02T05:00:00Z' }),
    school(2, 'Beta Public School', { balance: -4.2, alertState: 'negative', messages: 100, spent: 20 }),
    school(3, 'Gamma Academy', { balance: 20, alertState: 'low', messages: 40, spent: 8 }),
  ],
}
const dashboard = (balance: number, alertState: string) => ({
  schoolName: 'Beta Public School', tier: 'standard',
  month: '2026-10', balance, alertState, lowBalanceAlert: 50, inPlan: true, planCreditPerMonth: 200, spent: 20, messages: 100,
  planCreditLeft: balance > 0 ? 20 : 0, paidCredit: balance > 0 ? balance - 20 : 0, planCreditExpires: '2026-10-31', rechargeFeePercent: 5, rechargePhone: null,
  byCategory: [
    { category: 'authentication', messages: 10, spent: 2, price: 0.2 }, { category: 'utility', messages: 90, spent: 18, price: 0.2 },
    { category: 'marketing', messages: 0, spent: 0, price: 1.2 },
  ],
  byPurpose: [{ purpose: 'login_details', messages: 80, spent: 16 }, { purpose: 'password_reset', messages: 20, spent: 4 }],
  status: { sent: 5, delivered: 80, read: 10, failed: 2, blocked: 0, queued: 0 },
  daily: [{ day: '2026-10-19', messages: 100, spent: 20 }],
  ledger: [{ id: 1, type: 'grant', amount: 200, balanceAfter: 200, category: null, reference: null, note: 'Plan credit for 2026-10', createdBy: 'system', createdAt: '2026-10-01T00:05:00Z' }],
  recent: [{ id: 9, purpose: 'password_reset', recipientName: 'Asha', recipientPhone: '••••3210', status: 'delivered', failureReason: null, category: 'utility', charge: 0.2, createdAt: '2026-10-19T09:00:00Z' }],
})

async function signIn(page: Page) {
  const token = jwt.sign({ userId: 1, role: 'platform_admin', firstLogin: false, profileCompleted: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: 'wlyl-platform', value: token, url: 'http://localhost:3000' }])
}

async function mock(page: Page) {
  const calls: { url: string; method: string; body: unknown }[] = []
  await page.route('**/api/platform/renewals**', r => r.fulfill({ json: { open_count: 0 } }))
  await page.route('**/api/platform/whatsapp**', async r => {
    const req = r.request()
    const url = new URL(req.url())
    const body = req.postData() ? JSON.parse(req.postData()!) : null
    calls.push({ url: url.pathname + url.search, method: req.method(), body })
    if (url.pathname.endsWith('/rates')) return r.fulfill({ json: { ok: true } })
    if (url.pathname.endsWith('/recharge-check')) return r.fulfill({ json: { status: 'paid' } })
    if (/\/whatsapp\/\d+$/.test(url.pathname)) {
      if (req.method() === 'POST') return r.fulfill({ json: { ok: true, balance: 195.8 } })
      return r.fulfill({ json: dashboard(-4.2, 'negative') })
    }
    return r.fulfill({ json: overview })
  })
  return calls
}

test.describe('Platform Admin — WhatsApp credits', () => {
  test.beforeEach(async ({ page }) => { await signIn(page) })

  test('overview: totals, per-category cost vs billed, schools needing attention first', async ({ page }) => {
    await mock(page)
    await page.goto('/platform-admin/whatsapp')
    await expect(page.getByTestId('pwa-tile-billed')).toContainText('₹68.00')
    await expect(page.getByTestId('pwa-tile-credit')).toContainText('Paid credit held')
    await expect(page.getByTestId('pwa-tile-credit')).toContainText('₹50.00 free plan credit (expires)')
    await expect(page.getByTestId('pwa-tile-cost')).toContainText('₹44.20')
    await expect(page.getByTestId('pwa-tile-margin')).toContainText('₹73.80')
    await expect(page.getByTestId('pwa-tile-margin')).toContainText('₹23.80 on messages + ₹50.00 recharge fees')
    await expect(page.getByTestId('pwa-tile-owed')).toContainText('1 out of credit · 1 running low')
    await expect(page.getByTestId('pwa-categories-marketing')).toContainText('Marketing')
    await page.screenshot({ path: 'test-results/tour/p1-overview.png', fullPage: true })
    await page.getByTestId('pwa-tab-schools').click()
    // Out-of-credit school first, then running low, then healthy.
    const ids = await page.locator('[data-testid^="pwa-school-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid')))
    expect(ids.filter(i => /^pwa-school-\d+$/.test(i ?? ''))).toEqual(['pwa-school-2', 'pwa-school-3', 'pwa-school-1'])
    await expect(page.getByTestId('pwa-state-2')).toContainText('Credit used up')
    await expect(page.getByTestId('pwa-state-3')).toContainText('Running low')
    await page.screenshot({ path: 'test-results/tour/p2-schools.png', fullPage: true })
  })

  test('filter and search narrow the school list', async ({ page }) => {
    await mock(page)
    await page.goto('/platform-admin/whatsapp?tab=schools')
    await page.getByTestId('pwa-filter').selectOption('negative')
    await expect(page.getByTestId('pwa-school-2')).toBeVisible()
    await expect(page.getByTestId('pwa-school-1')).toHaveCount(0)
    await page.getByTestId('pwa-filter').selectOption('all')
    await page.getByTestId('pwa-search').fill('gamma')
    await expect(page.getByTestId('pwa-school-3')).toBeVisible()
    await expect(page.getByTestId('pwa-school-2')).toHaveCount(0)
    await page.getByTestId('pwa-search').fill('nothing matches')
    await expect(page.getByTestId('pwa-empty')).toBeVisible()
  })

  test('changing the month refetches that month', async ({ page }) => {
    const calls = await mock(page)
    await page.goto('/platform-admin/whatsapp')
    await expect(page.getByTestId('pwa-tile-billed')).toBeVisible()
    await page.getByTestId('pwa-month-prev').click()
    await expect.poll(() => calls.some(c => c.url.includes('month=2026-09'))).toBe(true)
    await expect(page.getByTestId('pwa-month-next')).toBeEnabled()
  })

  test('school drawer shows the negative balance and recharge preview, and posts the credit', async ({ page }) => {
    const calls = await mock(page)
    await page.goto('/platform-admin/whatsapp?tab=schools')
    await page.getByTestId('pwa-open-2').click()
    await expect(page.getByTestId('pwa-school-view-balance')).toHaveText('−₹4.20')
    await expect(page.getByTestId('pwa-school-view-negative-note')).toContainText('owed')
    await page.getByTestId('pwa-credit-open').click()
    await page.getByTestId('pwa-credit-amount').fill('200')
    await expect(page.getByTestId('pwa-credit-submit')).toBeDisabled()          // a recharge needs its payment reference
    await page.getByTestId('pwa-credit-reference').fill('UTR12345')
    await expect(page.getByTestId('pwa-credit-preview')).toContainText('₹195.80')
    await expect(page.getByTestId('pwa-credit-preview')).toContainText('cleared first')
    await page.screenshot({ path: 'test-results/tour/p3-school-drawer.png', fullPage: true })
    await page.getByTestId('pwa-credit-submit').click()
    await expect.poll(() => calls.find(c => c.method === 'POST')?.body).toEqual({ type: 'topup', amount: 200, reference: 'UTR12345' })
    await expect(page.getByTestId('pwa-credit-form')).toHaveCount(0)
  })

  test('tabs explain themselves; templates and settings are their own tabs', async ({ page }) => {
    await mock(page)
    await page.route('**/api/platform/whatsapp/templates', r => r.fulfill({ json: { footer: 'Reply STOP to stop these messages', metaConnected: false, templates: [
      { key: 'general_notice', metaName: 'wlyl_general_notice', title: 'General notice', description: '', header: 'none', category: 'utility', status: 'approved', rejectedReason: null, body: 'Notice from {{1}}:\n\n{{2}}', price: 0.2 },
      { key: 'notice_with_image', metaName: 'wlyl_notice_image', title: 'Notice with picture', description: '', header: 'image', category: 'utility', status: 'pending', rejectedReason: null, body: 'Notice from {{1}}:\n\n{{2}}', price: 0.2 },
      { key: 'event', metaName: 'wlyl_event', title: 'Event / celebration', description: '', header: 'none', category: 'marketing', status: 'rejected', rejectedReason: 'INVALID_FORMAT', body: 'Dear {{1}}, {{2}} warmly invites you to {{3}} on {{4}}. {{5}}', price: 1.2 },
      { key: 'holiday', metaName: 'wlyl_holiday', title: 'Holiday', description: '', header: 'none', category: 'utility', status: 'not_submitted', rejectedReason: null, body: 'Dear {{1}}, {{2}} will remain closed on {{3}}…', price: 0.2 },
    ] } }))
    await page.goto('/platform-admin/whatsapp')
    await expect(page.getByTestId('pwa-tab-help')).toContainText('This month across all schools')
    await page.getByTestId('pwa-tab-templates').click()
    await expect(page.getByTestId('pwa-tab-help')).toContainText('Meta also decides its type')
    await expect(page.getByTestId('pwa-templates-not-connected')).toBeVisible()
    await page.screenshot({ path: 'test-results/tour/p6-templates.png', fullPage: true })
    await page.getByTestId('pwa-tab-settings').click()
    await expect(page.getByTestId('pwa-rate-used-marketing')).toContainText('Marketing')
    await expect(page.getByTestId('pwa-month')).toHaveCount(0)
  })

  test('WhatsApp can be turned off for one school', async ({ page }) => {
    await mock(page)
    let override: unknown = null
    await page.route('**/api/platform/schools/2/feature-overrides', r => { override = JSON.parse(r.request().postData() ?? 'null'); return r.fulfill({ json: { ok: true } }) })
    page.on('dialog', d => d.accept())
    await page.goto('/platform-admin/whatsapp?tab=schools')
    await page.getByTestId('pwa-open-2').click()
    await page.getByTestId('pwa-whatsapp-switch').click()
    await expect.poll(() => override).toEqual({ feature_key: 'whatsapp', enabled: false })
  })

  test('close WhatsApp account: refunds go back to the original payments; offline part needs a bank reference', async ({ page }) => {
    await mock(page)
    let posted: unknown = null
    const plan = {
      balance: 150, planCredit: 20, paidCredit: 130, debt: 0, totalRefund: 153.4, pendingRefunds: 0, whatsappOn: true,
      cashfree: [{ orderId: 'wa_2_x_aaaaaa', paidOn: '2026-10-05', paid: 118, credit: 95, amount: 112.1 }],
      manualCredit: 35, manualAmount: 41.3, refunds: [],
    }
    await page.route('**/api/platform/whatsapp/2/closure', r => {
      if (r.request().method() === 'POST') { posted = JSON.parse(r.request().postData() ?? 'null'); return r.fulfill({ json: { refunded: [{ amount: 112.1, status: 'pending' }, { amount: 41.3, status: 'success' }], planExpired: 20, debt: 0 } }) }
      return r.fulfill({ json: plan })
    })
    page.on('dialog', d => d.accept())
    await page.goto('/platform-admin/whatsapp?tab=schools')
    await page.getByTestId('pwa-open-2').click()
    await page.getByTestId('pwa-closure-open').click()
    await expect(page.getByTestId('pwa-closure-plan')).toContainText('₹20.00 of plan credit expires')
    await expect(page.getByTestId('pwa-closure-cashfree')).toContainText('₹112.10')
    await expect(page.getByTestId('pwa-closure-manual')).toContainText('₹41.30 came in offline')
    await expect(page.getByTestId('pwa-closure-total')).toHaveText('₹153.40')
    await expect(page.getByTestId('pwa-closure-submit')).toBeDisabled()
    await page.getByTestId('pwa-closure-reference').fill('UTR-OUT-1')
    await page.screenshot({ path: 'test-results/tour/p7-closure.png', fullPage: true })
    await page.getByTestId('pwa-closure-submit').click()
    await expect.poll(() => posted).toEqual({ manualReference: 'UTR-OUT-1' })
    await expect(page.getByTestId('pwa-closure-done')).toContainText('Refunds started: ₹153.40')
  })

  test('a correction must say why', async ({ page }) => {
    await mock(page)
    await page.goto('/platform-admin/whatsapp?tab=schools')
    await page.getByTestId('pwa-open-2').click()
    await page.getByTestId('pwa-credit-open').click()
    await page.getByTestId('pwa-credit-type-adjustment').click()
    await page.getByTestId('pwa-credit-amount').fill('-5')
    await expect(page.getByTestId('pwa-credit-submit')).toBeDisabled()
    await page.getByTestId('pwa-credit-note').fill('Duplicate send')
    await expect(page.getByTestId('pwa-credit-submit')).toBeEnabled()
  })

  test('prices and plan credit save as one request', async ({ page }) => {
    const calls = await mock(page)
    await page.goto('/platform-admin/whatsapp')
    await page.getByTestId('pwa-tab-settings').click()
    await expect(page.getByTestId('pwa-rate-used-authentication')).toContainText('password-reset codes')
    await page.screenshot({ path: 'test-results/tour/p5-settings.png', fullPage: true })
    await page.getByTestId('pwa-rate-price-marketing').fill('1.5')
    await page.getByTestId('pwa-grant-standard').fill('250')
    await expect(page.getByTestId('pwa-recharge-fee-example')).toContainText('₹95.00 of credit; ₹5.00 is WLYL')
    await page.getByTestId('pwa-recharge-fee').fill('6')
    await expect(page.getByTestId('pwa-recharge-fee-example')).toContainText('₹94.00 of credit')
    await page.getByTestId('pwa-rates-save').click()
    await expect(page.getByTestId('pwa-rates-msg')).toContainText('Saved')
    const put = calls.find(c => c.method === 'PUT')!.body as { rates: Record<string, { price: number }>; grants: { tier: string; monthlyCredit: number }[] }
    expect(put.rates.marketing.price).toBe(1.5)
    expect(put.grants.find(g => g.tier === 'standard')?.monthlyCredit).toBe(250)
    expect((put as unknown as { rechargeFeePercent: number }).rechargeFeePercent).toBe(6)
  })

  test('online recharges: money collected this month and a support check on a pending order', async ({ page }) => {
    const calls = await mock(page)
    await page.goto('/platform-admin/whatsapp')
    await page.getByTestId('pwa-tab-recharges').click()
    await expect(page.getByTestId('pwa-recharges-totals')).toBeVisible()
    await page.screenshot({ path: 'test-results/tour/p4-recharges.png', fullPage: true })
    await expect(page.getByTestId('pwa-recharges-totals')).toContainText('1 paid · collected ₹1,180.00 (₹1,000.00 recharged + ₹180.00 GST) · WLYL fee ₹50.00 · credit given ₹950.00 · 1 waiting')
    await expect(page.getByTestId('pwa-recharge-wa_1_mabc11_d4e5f6')).toContainText('98765 · upi')
    await page.getByTestId('pwa-recharge-check-wa_2_mabc12_a1b2c3').click()
    await expect(page.getByTestId('pwa-recharge-check-msg')).toContainText('Paid — credit added.')
    expect(calls.find(c => c.url.includes('recharge-check'))?.body).toEqual({ orderId: 'wa_2_mabc12_a1b2c3' })
  })

  test('a failed load offers a retry', async ({ page }) => {
    await page.route('**/api/platform/renewals**', r => r.fulfill({ json: { open_count: 0 } }))
    let fail = true
    await page.route('**/api/platform/whatsapp**', r => fail ? r.fulfill({ status: 500, json: { error: 'Internal server error' } }) : r.fulfill({ json: overview }))
    await page.goto('/platform-admin/whatsapp')
    await expect(page.getByTestId('pwa-error')).toContainText('Internal server error')
    fail = false
    await page.getByTestId('pwa-retry').click()
    await expect(page.getByTestId('pwa-tile-billed')).toBeVisible()
  })
})
