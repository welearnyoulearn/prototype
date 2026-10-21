// School Admin → WhatsApp → Send message / Sent messages. UI only: every API is mocked (no database,
// nothing really sent). Covers: what is sent matches exactly what the admin selected, the no-credit
// alerts, a message paused for credit, and that it continues after a recharge.
import { test, expect, type Page } from '@playwright/test'
import jwt from 'jsonwebtoken'

try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }
const SECRET = process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production'

const templates = [
  { key: 'general_notice', title: 'General notice', description: 'Any short notice.', header: 'none', price: 0.2,
    body: 'Notice from {{1}}:\n\n{{2}}\n\nPlease contact the school office for any questions.',
    vars: [{ key: 'school', label: 'School name', source: 'school', maxLength: 120 }, { key: 'message', label: 'Message', source: 'input', maxLength: 600 }] },
  { key: 'holiday', title: 'Holiday', description: 'School closed on a date.', header: 'none', price: 0.2,
    body: 'Dear {{1}}, {{2}} will remain closed on {{3}} on account of {{4}}. Classes will resume on {{5}}.',
    vars: [{ key: 'recipient', label: 'Recipient name', source: 'recipient', maxLength: 80 }, { key: 'school', label: 'School name', source: 'school', maxLength: 120 },
      { key: 'date', label: 'Closed on', source: 'input', maxLength: 60 }, { key: 'reason', label: 'Reason', source: 'input', maxLength: 80 }, { key: 'resume', label: 'Classes resume on', source: 'input', maxLength: 60 }] },
  { key: 'notice_with_image', title: 'Notice with picture', description: 'With a poster.', header: 'image', price: 0.2,
    body: 'Notice from {{1}}:\n\n{{2}}', vars: [{ key: 'school', label: 'School name', source: 'school', maxLength: 120 }, { key: 'message', label: 'Message', source: 'input', maxLength: 600 }] },
]

const wallet = (balance: number) => ({
  month: '2026-10', balance, alertState: balance < 0 ? 'negative' : balance <= 50 ? 'low' : 'ok', lowBalanceAlert: 50, inPlan: true, planCreditPerMonth: 200, rechargeFeePercent: 5, planCreditLeft: 0, paidCredit: Math.max(balance, 0), planCreditExpires: '2026-10-31',
  spent: 0, messages: 0, byCategory: [], byPurpose: [], status: { sent: 0, delivered: 0, read: 0, failed: 0, blocked: 0, queued: 0 }, daily: [], ledger: [], recent: [],
})
const campaign = (over: Record<string, unknown>) => ({
  id: 41, templateKey: 'holiday', title: 'Holiday', status: 'sending', pauseReason: null, audience: 'parents,teachers',
  classes: [{ grade: '6', section: 'A' }], total: 3, price: 0.2, counts: { pending: 3, sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0 },
  spent: 0, createdBy: 'Principal P', createdAt: '2026-10-21T04:00:00Z', finishedAt: null, mediaName: null, ...over,
})

type Opts = { balance?: number; available?: number; campaigns?: () => unknown[] }
async function setup(page: Page, opts: Opts = {}) {
  const token = jwt.sign({ userId: 5, role: 'school_admin', schoolId: 1, schoolCode: 'S1', firstLogin: false, profileCompleted: true, sid: 'e2e' }, SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: 'wlyl-auth', value: token, url: 'http://localhost:3000' }])
  const calls: { path: string; method: string; body: Record<string, unknown> | null }[] = []
  await page.route('**/api/**', r => r.fulfill({ json: {} }))
  await page.route('**/api/auth/me', r => r.fulfill({ json: { role: 'school_admin', school_id: 1, school_name: 'Alpha School' } }))
  await page.route('**/api/schools/1', r => r.fulfill({ json: { id: 1, name: 'Alpha School', type: 'school', city: 'Hyderabad', country: 'India', status: 'active' } }))
  await page.route('**/api/schools/1/subscription', r => r.fulfill({ json: { tier: 'standard' } }))
  await page.route('**/api/school/enabled-features**', r => r.fulfill({ json: { enabled: ['whatsapp'] } }))
  await page.route('**/api/classes**', r => r.fulfill({ json: [{ grade: '6', section: 'A' }, { grade: '6', section: 'B' }, { grade: '7', section: 'A' }] }))
  const balance = opts.balance ?? 120
  await page.route('**/api/whatsapp/wallet**', r => r.fulfill({ json: wallet(balance) }))
  await page.route('**/api/whatsapp/templates', r => r.fulfill({ json: templates }))
  await page.route('**/api/whatsapp/campaigns**', async r => {
    const req = r.request()
    const url = new URL(req.url())
    const body = req.postData() ? JSON.parse(req.postData()!) : null
    calls.push({ path: url.pathname, method: req.method(), body })
    if (url.pathname.endsWith('/preview')) {
      const avail = opts.available ?? balance
      const n = body.audience.includes('teachers') ? 3 : 2
      const cost = Math.round(n * 0.2 * 100) / 100
      const missing = body.templateKey === 'holiday' ? ['date', 'reason', 'resume'].filter(k => !body.inputs[k]) : (!body.inputs.message ? ['message'] : [])
      const blocker = missing.length ? 'missing_inputs' : avail <= 0 ? 'no_credit' : avail < cost ? 'insufficient_credit' : null
      const messages: Record<string, string> = { missing_inputs: 'Fill in every field of the message.', no_credit: 'You have no WhatsApp credit. Recharge to send messages.', insufficient_credit: 'Not enough WhatsApp credit for this many messages. Recharge or narrow the audience.' }
      const text = body.templateKey === 'holiday'
        ? `Dear Ramesh, Alpha School will remain closed on ${body.inputs.date ?? ''} on account of ${body.inputs.reason ?? ''}. Classes will resume on ${body.inputs.resume ?? ''}.`
        : `Notice from Alpha School:\n\n${body.inputs.message ?? ''}`
      return r.fulfill({ json: { text, sendCount: n, price: 0.2, cost, balance, available: avail, canSend: !blocker, blocker, blockerMessage: blocker ? messages[blocker] : null, missing,
        recipients: { total: n + 2, noPhone: 1, optedOut: 1, duplicates: 0 } } })
    }
    if (/\/cancel$/.test(url.pathname)) return r.fulfill({ json: { ok: true } })
    if (req.method() === 'POST') return r.fulfill({ status: 201, json: { id: 41, sendCount: 3, cost: 0.6 } })
    if (/\/campaigns\/\d+$/.test(url.pathname)) return r.fulfill({ json: { ...campaign({}), recipients: [{ name: 'Parent One', role: 'parent', phone: '••••0001', status: 'sent', reason: null, delivery: 'read' }, { name: 'Parent Two', role: 'parent', phone: '••••0002', status: 'skipped', reason: 'opted_out', delivery: null }] } })
    return r.fulfill({ json: opts.campaigns ? opts.campaigns() : [] })
  })
  await page.route('**/api/whatsapp/recharge**', r => r.fulfill({ json: { orderId: 'wa_1_x_a1b2c3', status: 'paid', credit: 500, total: 590 } }))
  return calls
}

test.describe('School Admin — WhatsApp composer', () => {
  test('what is sent is exactly what the admin selected (template, fields, groups, classes)', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-template-holiday').click()
    await page.getByTestId('wa-input-date').fill('Friday, 31 October')
    await page.getByTestId('wa-input-reason').fill('Diwali')
    await expect(page.getByTestId('wa-blocker-missing_inputs')).toBeVisible()
    await expect(page.getByTestId('wa-send-btn')).toBeDisabled()
    await page.getByTestId('wa-input-resume').fill('Monday, 3 November')
    await page.getByTestId('wa-audience-teachers').click()
    await page.getByTestId('wa-class-6-A').click()
    await expect(page.getByTestId('wa-preview-text')).toContainText('closed on Friday, 31 October on account of Diwali')
    await expect(page.getByTestId('wa-preview-count')).toHaveText('3 people')
    await expect(page.getByTestId('wa-preview-skipped')).toContainText('1 without a WhatsApp number')
    await expect(page.getByTestId('wa-preview-skipped')).toContainText('1 who replied STOP')
    await expect(page.getByTestId('wa-preview-cost')).toHaveText('₹0.60')
    await expect(page.getByTestId('wa-preview-after')).toHaveText('₹119.40')
    await expect(page.getByTestId('wa-preview-example-note')).toBeVisible()
    await page.screenshot({ path: 'test-results/tour/s1-send-message.png', fullPage: true })
    await page.getByTestId('wa-send-btn').click()
    await page.getByRole('button', { name: 'Send now' }).click()
    await expect.poll(() => calls.find(c => c.method === 'POST' && c.path === '/api/whatsapp/campaigns')?.body).toEqual({
      templateKey: 'holiday',
      inputs: { date: 'Friday, 31 October', reason: 'Diwali', resume: 'Monday, 3 November' },
      audience: 'parents,teachers', classes: [{ grade: '6', section: 'A' }], mediaId: null, mediaName: null,
    })
    await expect(page.getByTestId('wa-tab-sent')).toHaveAttribute('aria-selected', 'true')
  })

  test('no credit: composer explains why and offers recharge; nothing can be sent', async ({ page }) => {
    const calls = await setup(page, { balance: -3.4, available: -3.4 })
    await page.goto('/school-admin?tab=whatsapp')
    await expect(page.getByTestId('wa-strip-balance')).toHaveText('−₹3.40')
    await page.getByTestId('wa-template-general_notice').click()
    await page.getByTestId('wa-input-message').fill('PTM tomorrow')
    await expect(page.getByTestId('wa-blocker-no_credit')).toContainText('You have no WhatsApp credit')
    await page.screenshot({ path: 'test-results/tour/s2-send-no-credit.png', fullPage: true })
    await expect(page.getByTestId('wa-send-btn')).toBeDisabled()
    await page.getByTestId('wa-blocker-recharge').click()
    await expect(page.getByTestId('wa-recharge-dialog')).toBeVisible()
    expect(calls.some(c => c.method === 'POST' && c.path === '/api/whatsapp/campaigns')).toBe(false)
  })

  test('not enough credit for this audience', async ({ page }) => {
    await setup(page, { balance: 0.5, available: 0.5 })
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-template-general_notice').click()
    await page.getByTestId('wa-input-message').fill('PTM tomorrow')
    await page.getByTestId('wa-audience-teachers').click()       // 3 people = ₹0.60 > ₹0.50
    await expect(page.getByTestId('wa-blocker-insufficient_credit')).toBeVisible()
    await expect(page.getByTestId('wa-send-btn')).toBeDisabled()
    await page.getByTestId('wa-audience-teachers').click()       // back to 2 people = ₹0.40
    await expect(page.getByTestId('wa-send-btn')).toBeEnabled()
  })

  test('a picture template needs its picture before it can be sent', async ({ page }) => {
    await setup(page)
    await page.route('**/api/whatsapp/media', r => r.fulfill({ json: { mediaId: 'media-123', name: 'poster.png' } }))
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-template-notice_with_image').click()
    await page.getByTestId('wa-input-message').fill('Sports day schedule')
    await page.getByTestId('wa-media-input').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) })
    await expect(page.getByTestId('wa-media-attached')).toContainText('poster.png')
  })

  test('paused for credit: alert in Sent messages; after recharge it continues and finishes', async ({ page }) => {
    let phase: 'paused' | 'resumed' | 'done' = 'paused'
    await setup(page, {
      balance: 0.1,
      campaigns: () => [phase === 'paused'
        ? campaign({ status: 'paused', pauseReason: 'no_credit', counts: { pending: 2, sent: 1, delivered: 1, read: 0, failed: 0, skipped: 0 }, spent: 0.2 })
        : phase === 'resumed'
          ? campaign({ status: 'sending', counts: { pending: 1, sent: 2, delivered: 1, read: 0, failed: 0, skipped: 0 }, spent: 0.4 })
          : campaign({ status: 'done', counts: { pending: 0, sent: 3, delivered: 3, read: 1, failed: 0, skipped: 0 }, spent: 0.6 })],
    })
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-tab-sent').click()
    await expect(page.getByTestId('wa-campaign-status-41')).toHaveText('Paused')
    await expect(page.getByTestId('wa-campaign-paused-41')).toContainText('your WhatsApp credit ran out. 2 messages will go out automatically after you recharge')
    await page.screenshot({ path: 'test-results/tour/s3-sent-paused.png', fullPage: true })
    await page.getByTestId('wa-campaign-recharge-41').click()
    await expect(page.getByTestId('wa-recharge-dialog')).toBeVisible()
    // The school pays; Cashfree sends them back; the server credits and resumes the message.
    phase = 'resumed'
    await page.goto('/school-admin?tab=whatsapp&recharge_order=wa_1_x_a1b2c3')
    await expect(page.getByTestId('wa-recharge-outcome-paid')).toContainText('₹500.00 has been added')
    await page.getByTestId('wa-tab-sent').click()
    await expect(page.getByTestId('wa-campaign-status-41')).toHaveText('Sending')
    await expect(page.getByTestId('wa-campaign-paused-41')).toHaveCount(0)
    phase = 'done'                                                // the page keeps polling while sending
    await expect(page.getByTestId('wa-campaign-status-41')).toHaveText('Finished', { timeout: 10_000 })
    await expect(page.getByTestId('wa-campaign-counts-41')).toContainText('3 sent · 3 delivered · 1 read')
  })

  test('stop sending, and see who got it', async ({ page }) => {
    const calls = await setup(page, { campaigns: () => [campaign({})] })
    await page.goto('/school-admin?tab=whatsapp')
    await page.getByTestId('wa-tab-sent').click()
    await page.getByTestId('wa-campaign-view-41').click()
    await expect(page.getByTestId('wa-recipients')).toContainText('Replied STOP')
    await expect(page.getByTestId('wa-recipients')).toContainText('Read')
    await page.keyboard.press('Escape')
    await page.getByTestId('wa-campaign-cancel-41').click()
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect.poll(() => calls.some(c => c.path === '/api/whatsapp/campaigns/41/cancel')).toBe(true)
  })
})
