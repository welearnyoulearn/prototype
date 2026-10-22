// Plan bills paid online (DOCS/PAYMENTS-WORKFLOW.md §2): the public pay page, the "activate / paused" lock
// screen, the renewal pay bar, the school's Bills list and the Platform Admin bill drawer. UI only: every
// API is mocked and Cashfree's checkout script is stubbed — no database, no real payment.
import { test, expect, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'

try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }
const SECRET = process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production'
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const ORDER = 'pl_7_mabc12_a1b2c3'

const bill = (over: Record<string, unknown> = {}) => ({
  number: 'WLYL-P-2026-7', schoolName: 'Alpha School', title: 'Plan · Standard 2026–27', billDate: '2026-10-22', dueDate: '2026-11-06',
  lines: [{ description: 'Plan · Standard 2026–27', amount: 10000 }], subtotal: 10000, gst: 1800, total: 11800, paid: 0, left: 11800,
  state: 'due', note: 'Your plan becomes active as soon as this bill is paid.', onlineReady: true,
  gstLines: [{ label: 'CGST 9%', amount: 900 }, { label: 'SGST 9%', amount: 900 }],
  billTo: { name: 'Sri Vidya Educational Trust', address: '1 MG Road, Hyderabad, 500001', stateCode: '36', gstin: null },
  billing: { legalName: 'Sri Vidya Educational Trust', address: '1 MG Road', city: 'Hyderabad', stateCode: '36', pin: '500001', gstin: '' },
  termsAccepted: false, isRequest: true, invoiceUrl: null,
  bank: { name: 'WeLearnYouLearn Pvt Ltd', account: '000111222333', ifsc: 'HDFC0000001', bank: 'HDFC Bank' }, supportEmail: 'support@wlyl.test',
  ...over,
})

async function stubCheckout(page: Page) {
  await page.route('https://sdk.cashfree.com/js/v3/cashfree.js', r => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.Cashfree = function (o) { return { checkout: function (c) { window.__cf = { mode: o.mode, session: c.paymentSessionId }; return new Promise(function () {}) } } }',
  }))
}

test.describe('Pay link — public page', () => {
  test('shows the bill, asks for a mobile number and opens Cashfree for the exact amount', async ({ page }) => {
    const posts: unknown[] = []
    await page.route(`**/api/pay/${TOKEN}**`, async r => {
      if (r.request().method() === 'POST') {
        posts.push(JSON.parse(r.request().postData() ?? 'null'))
        return r.fulfill({ json: { orderId: ORDER, paymentSessionId: 'sess_123', mode: 'sandbox', amount: 11800 } })
      }
      return r.fulfill({ json: { bill: bill(), payment: null, checkFailed: false } })
    })
    await stubCheckout(page)
    await page.goto(`/pay/${TOKEN}`)
    await expect(page.getByTestId('pay-amount')).toHaveText('₹11,800.00')
    await expect(page.getByTestId('pay-note')).toContainText('active as soon as this bill is paid')
    await expect(page.getByTestId('pay-bank')).toContainText('HDFC0000001')
    await page.screenshot({ path: 'test-results/tour/p1-pay-page.png', fullPage: true })
    await page.getByTestId('pay-button').click()
    await expect(page.getByTestId('pay-error')).toContainText('10-digit')
    await page.getByTestId('pay-phone').fill('98765 43210')
    await page.getByTestId('pay-button').click()
    await expect(page.getByTestId('pay-error')).toContainText('your name')
    await page.getByTestId('pay-name').fill('Asha')
    await page.getByTestId('pay-button').click()
    await expect(page.getByTestId('pay-error')).toContainText('accept the Terms')
    await page.getByTestId('pay-accept').check()
    await expect(page.getByTestId('pay-billing')).toContainText('Telangana')
    await page.getByTestId('pay-button').click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __cf?: { session: string } }).__cf?.session)).toBe('sess_123')
    expect(posts).toEqual([{ phone: '9876543210', acceptedBy: 'Asha', accept: true,
      billing: { legalName: 'Sri Vidya Educational Trust', address: '1 MG Road', city: 'Hyderabad', stateCode: '36', pin: '500001', gstin: '' } }])
    await expect(page.getByText('CGST 9%')).toBeVisible()
  })

  for (const [name, payment, testId] of [
    ['paid', { status: 'paid', refunded: false }, 'pay-outcome-paid'],
    ['paid twice → refunded', { status: 'paid', refunded: true }, 'pay-outcome-refunded'],
    ['checkout closed', { status: 'created', refunded: false, attempt: 'none' }, 'pay-outcome-failed'],
    ['bank still confirming', { status: 'created', refunded: false, attempt: 'pending' }, 'pay-outcome-pending'],
    ['needs checking', { status: 'failed', refunded: false }, 'pay-outcome-review'],
  ] as const) {
    test(`return from Cashfree: ${name}`, async ({ page }) => {
      const state = payment.status === 'paid' && !payment.refunded ? { state: 'paid', paid: 11800, left: 0 } : {}
      await page.route(`**/api/pay/${TOKEN}**`, r => r.fulfill({ json: { bill: bill(state), payment, checkFailed: false } }))
      await page.goto(`/pay/${TOKEN}?order=${ORDER}`)
      await expect(page.getByTestId(testId)).toBeVisible()
      if (testId === 'pay-outcome-paid') await expect(page.getByTestId('pay-state-paid')).toBeVisible()
      if (testId === 'pay-outcome-refunded') await expect(page.getByTestId(testId)).toContainText('refunded in full')
    })
  }

  test('cancelled bill, online payment unavailable, and a bad link', async ({ page }) => {
    await page.route(`**/api/pay/${TOKEN}**`, r => r.fulfill({ json: { bill: bill({ state: 'cancelled', left: 0 }), payment: null, checkFailed: false } }))
    await page.goto(`/pay/${TOKEN}`)
    await expect(page.getByTestId('pay-state-cancelled')).toBeVisible()
    await expect(page.getByTestId('pay-button')).toHaveCount(0)

    await page.unroute(`**/api/pay/${TOKEN}**`)
    await page.route(`**/api/pay/${TOKEN}**`, r => r.fulfill({ json: { bill: bill({ onlineReady: false }), payment: null, checkFailed: false } }))
    await page.reload()
    await expect(page.getByTestId('pay-offline-only')).toBeVisible()
    await expect(page.getByTestId('pay-bank')).toBeVisible()

    await page.route('**/api/pay/nope**', r => r.fulfill({ status: 404, json: { error: 'This payment link is not valid.' } }))
    await page.goto('/pay/nope')
    await expect(page.getByTestId('pay-load-error')).toContainText('not valid')
  })
})

// ── School portals ──
async function schoolSession(page: Page, role: 'school_admin' | 'vice_principal', status: Record<string, unknown>) {
  const token = jwt.sign({ userId: 5, role, schoolId: 1, schoolCode: 'S1', firstLogin: false, profileCompleted: true, passwordChanged: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: 'wlyl-auth', value: token, url: 'http://localhost:3000' }])
  await page.route('**/api/**', r => r.fulfill({ json: {} }))
  await page.route('**/api/auth/me', r => r.fulfill({ json: { role, school_id: 1, school_name: 'Alpha School' } }))
  await page.route('**/api/schools/1', r => r.fulfill({ json: { id: 1, name: 'Alpha School', status: 'active' } }))
  await page.route('**/api/plan/status', r => r.fulfill({ json: {
    role, school_id: 1, tier: 'standard', plan_status: 'active', days_left: 300, plan_end_date: '2027-10-21', grace_ends: null, grace_days: 14,
    renewal_requested_at: null, can_manage: role === 'school_admin', ...status,
  } }))
}
const due = (over: Record<string, unknown>) => ({
  number: 'WLYL-P-2026-7', title: 'Plan · Standard 2026–27', left: 11800, pay_url: `https://app.example/pay/${TOKEN}`,
  lock_from: '2026-10-22', service_from: '2026-10-22', locked: true, kind: 'new', ...over,
})

test.describe('Pay-first in the portals', () => {
  test('new school: admin sees "Activate your plan" with the pay button (same-site link)', async ({ page }) => {
    await schoolSession(page, 'school_admin', { locked: true, lock_reason: 'payment_due', payment_due: due({}) })
    await page.goto('/school-admin')
    await expect(page.getByTestId('plan-pay-title')).toHaveText('Activate your school’s plan')
    await expect(page.getByTestId('plan-locked-pay')).toHaveText('Pay ₹11,800.00')
    await expect(page.getByTestId('plan-locked-pay')).toHaveAttribute('href', `/pay/${TOKEN}`)
    await expect(page.getByTestId('plan-locked-request')).toHaveCount(0)
    await page.screenshot({ path: 'test-results/tour/p1-activate.png', fullPage: true })
  })

  test('renewal unpaid past grace: paused screen with pay button and data export', async ({ page }) => {
    await schoolSession(page, 'school_admin', { locked: true, lock_reason: 'payment_due', payment_due: due({ kind: 'renewal', service_from: '2026-10-14' }) })
    await page.goto('/school-admin')
    await expect(page.getByTestId('plan-pay-title')).toHaveText('Your school’s access is paused')
    await expect(page.getByTestId('export-buttons')).toBeVisible()
  })

  test('staff who cannot pay (vice principal) are told to ask the administrator, with no bill shown', async ({ page }) => {
    await schoolSession(page, 'vice_principal', { locked: true, lock_reason: 'payment_due', payment_due: null })
    await page.goto('/school-admin')
    await expect(page.getByTestId('plan-locked-message')).toContainText('ask your school administrator')
    await expect(page.getByTestId('plan-locked-pay')).toHaveCount(0)
  })

  test('renewal bill waiting: amber bar before the end, red non-dismissible bar in the 7 days after', async ({ page }) => {
    await schoolSession(page, 'school_admin', { locked: false, lock_reason: null, payment_due: due({ kind: 'renewal', locked: false, service_from: '2099-01-01', lock_from: '2099-01-08' }) })
    await page.goto('/school-admin')
    await expect(page.getByTestId('plan-pay-bar')).toHaveAttribute('data-stage', 'before')
    await expect(page.getByTestId('plan-pay-bar-pay')).toHaveText('Pay ₹11,800.00')
    await page.getByTestId('plan-notice-dismiss').click()
    await expect(page.getByTestId('plan-pay-bar')).toHaveCount(0)

    await page.unroute('**/api/plan/status')
    await page.route('**/api/plan/status', r => r.fulfill({ json: {
      role: 'school_admin', school_id: 1, tier: 'standard', plan_status: 'active', days_left: 300, plan_end_date: '2027-10-21', grace_ends: null, grace_days: 14,
      renewal_requested_at: null, can_manage: true, locked: false, lock_reason: null,
      payment_due: due({ kind: 'renewal', locked: false, service_from: '2026-10-01', lock_from: '2099-01-08' }),
    } }))
    await page.reload()
    await expect(page.getByTestId('plan-pay-bar')).toHaveAttribute('data-stage', 'grace')
    await expect(page.getByTestId('plan-notice-dismiss')).toHaveCount(0)
    await page.screenshot({ path: 'test-results/tour/p1-grace-bar.png' })
  })
})

// ── Platform Admin bill drawer ──
const platformBill = (over: Record<string, unknown> = {}) => ({
  id: 7, number: 'WLYL-P-2026-7', schoolId: 1, schoolName: 'Alpha School', kind: 'plan', title: 'Plan · Standard 2026–27', billMonth: null,
  billDate: '2026-10-22', dueDate: '2026-11-06', subtotal: 10000, gst: 1800, total: 11800, paid: 0, status: 'due',
  lines: [{ id: 1, type: 'plan_fee', meterKey: null, description: 'Plan · Standard 2026–27', quantity: 1, unitRate: 10000, amount: 10000 }],
  payments: [], payUrl: `https://app.example/pay/${TOKEN}`, requiresPayment: true, lockFrom: '2026-10-22', pendingChange: null, pendingChangeApplied: false,
  cancelledReason: null, isRequest: false, invoiceUrl: null,
  gstLines: [{ label: 'IGST 18%', amount: 1800 }], billTo: { name: 'Alpha Trust', address: 'Bengaluru', stateCode: '29', gstin: null },
  onlinePayments: [
    { orderId: ORDER, amount: 11800, status: 'paid', method: 'upi', createdAt: '2026-10-22T05:00:00Z', paidAt: '2026-10-22T05:01:00Z', note: null, refund: 'failed' },
  ],
  ...over,
})

test.describe('Platform Admin — plan bills', () => {
  test('alerts, pay link, online attempts and cancel', async ({ page }) => {
    const token = jwt.sign({ userId: 1, role: 'platform_admin', firstLogin: false, profileCompleted: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
    await page.context().addCookies([{ name: 'wlyl-platform', value: token, url: 'http://localhost:3000' }])
    const posts: unknown[] = []
    await page.route('**/api/**', r => r.fulfill({ json: {} }))
    await page.route('**/api/platform/usage**', r => r.fulfill({ json: { month: '2026-10', meters: [], totals: {}, platform: {}, schools: [] } }))
    await page.route('**/api/platform/billing/7', async r => { posts.push(JSON.parse(r.request().postData() ?? 'null')); return r.fulfill({ json: { ok: true } }) })
    await page.route('**/api/platform/billing?**', r => r.fulfill({ json: {
      month: '2026-10', lastRun: null, nextRun: '2026-11-01T00:30:00Z', gstDetailsPending: false, bills: [platformBill()],
      alerts: {
        lockedForPayment: [{ schoolId: 1, schoolName: 'Alpha School', billId: 7, number: 'WLYL-P-2026-7', left: 11800, since: '2026-10-22' }],
        renewalsDue: [], refundProblems: [{ schoolId: 1, schoolName: 'Alpha School', billId: 7, orderId: ORDER, amount: 11800, problem: 'Automatic refund FAILED — refund ₹11,800.00 manually in Cashfree' }],
      },
    } }))
    await page.goto('/platform-admin/billing')
    await page.getByTestId('billing-tab-bills').click()
    await expect(page.getByTestId('billing-alerts-locked')).toContainText('1 school locked until paid')
    await expect(page.getByTestId('billing-alerts-refunds')).toContainText('need a person')
    await expect(page.getByTestId('bills-payfirst-7')).toContainText('School locked until paid')
    await page.getByTestId('bills-view-7').click()
    await expect(page.getByTestId('bill-drawer-payfirst')).toContainText('locked until this bill is paid')
    await expect(page.getByTestId('bill-drawer-paylink-url')).toHaveValue(`https://app.example/pay/${TOKEN}`)
    await expect(page.getByTestId(`bill-drawer-online-${ORDER}`)).toContainText('REFUND MANUALLY')
    await page.screenshot({ path: 'test-results/tour/p1-platform-drawer.png', fullPage: true })
    await page.getByTestId('bill-drawer-cancel').click()
    await page.getByTestId('bill-drawer-cancel-reason').fill('no')
    await page.getByTestId('bill-drawer-cancel-confirm').click()
    await expect(page.getByTestId('bill-drawer-message')).toContainText('at least 5')
    await page.getByTestId('bill-drawer-cancel-reason').fill('School is not renewing')
    await page.getByTestId('bill-drawer-cancel-confirm').click()
    await expect(page.getByTestId('bill-drawer-message')).toContainText('Bill cancelled')
    expect(posts).toEqual([{ action: 'cancel', reason: 'School is not renewing' }])
  })
})

test.describe('Setup checklist on the school Overview', () => {
  test('shows progress and opens the right screen; a bad response hides it without breaking the page', async ({ page }) => {
    await schoolSession(page, 'school_admin', { locked: false, lock_reason: null, payment_due: null })
    await page.route('**/api/schools/1/subscription', r => r.fulfill({ json: { tier: 'standard' } }))
    await page.route('**/api/school/enabled-features**', r => r.fulfill({ json: { enabled: ['staff', 'students'] } }))
    await page.route('**/api/school/setup-checklist', r => r.fulfill({ json: {
      done: 2, total: 5, complete: false, items: [
        { key: 'branding', label: 'School logo and receipt header', done: true, hint: '', tab: 'settings' },
        { key: 'classes', label: 'Classes and sections', done: true, hint: '', tab: 'class-management' },
        { key: 'staff', label: 'Staff accounts', done: false, hint: 'Add teachers and office staff so they can sign in.', tab: 'staff' },
        { key: 'students', label: 'Students and parents', done: false, hint: 'Import from Excel.', tab: 'students' },
        { key: 'fees', label: 'Fee structure', done: false, hint: 'Fee heads and amounts.', tab: 'fee-management' },
      ] } }))
    await page.goto('/school-admin')
    await expect(page.getByTestId('setup-checklist-progress')).toHaveText('2 of 5 done')
    await expect(page.getByTestId('setup-item-staff')).toHaveAttribute('data-done', 'false')
    await expect(page.getByTestId('setup-open-branding')).toHaveCount(0)

    await page.unroute('**/api/school/setup-checklist')
    await page.route('**/api/school/setup-checklist', r => r.fulfill({ json: {} }))
    await page.reload()
    await expect(page.getByTestId('setup-checklist')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'School sections' })).toBeVisible()
  })
})
