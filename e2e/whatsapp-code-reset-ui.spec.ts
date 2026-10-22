// "WhatsApp code" on the student, teacher and school-staff forgot-password pages (lib/accountOtp.ts).
// UI only: /api/auth/otp/* is mocked — no database, no WhatsApp.
import { test, expect } from '@playwright/test'

const CHALLENGE = '3f2a1b4c-1111-4222-8333-944455556666'
const PAGES = [
  { path: '/forgot-password', role: 'staff', login: 'admin@sv.in', reset: '/reset-password?token=abc' },
  { path: '/teacher/forgot-password', role: 'teacher', login: 'priya@sv.in', reset: '/teacher/reset-password?token=abc' },
  { path: '/student/forgot-password', role: 'student', login: 'SV-001', reset: '/student/reset-password?token=abc' },
] as const

for (const p of PAGES) {
  test(`${p.role}: email link stays the default; WhatsApp code → wrong code → right code → reset page`, async ({ page }) => {
    const posts: { url: string; body: Record<string, unknown> }[] = []
    let attempt = 0
    await page.route('**/api/auth/otp/send', async r => {
      posts.push({ url: 'send', body: JSON.parse(r.request().postData() ?? '{}') })
      return r.fulfill({ json: { ok: true, challengeId: CHALLENGE, resendAfter: 30, expiresInMinutes: 5 } })
    })
    await page.route('**/api/auth/otp/verify', async r => {
      posts.push({ url: 'verify', body: JSON.parse(r.request().postData() ?? '{}') })
      return ++attempt === 1
        ? r.fulfill({ status: 400, json: { error: 'Incorrect code. 4 tries left.', reason: 'incorrect', attemptsLeft: 4 } })
        : r.fulfill({ json: { ok: true, resetUrl: p.reset } })
    })
    await page.route(`**${p.reset.split('?')[0]}**`, r => r.fulfill({ contentType: 'text/html', body: '<p id="reset">reset page</p>' }))

    await page.goto(p.path)
    await expect(page.getByTestId('forgot-method-email')).toHaveAttribute('aria-selected', 'true')
    await page.getByTestId('forgot-method-whatsapp').click()
    await page.getByTestId('wa-code-login').fill(p.login)
    await page.getByTestId('wa-code-send').click()
    await expect(page.getByTestId('wa-code-sent')).toContainText(p.login)
    await expect(page.getByTestId('wa-code-resend')).toBeDisabled()
    const boxes = page.locator('[data-testid="wa-code-reset"] input')
    await boxes.first().fill('111111')
    await expect(page.getByText('Incorrect code. 4 tries left.')).toBeVisible()
    await page.locator('[data-testid="wa-code-reset"] input').first().fill('222222')
    await page.waitForURL(`**${p.reset.split('?')[0]}**`)
    expect(posts[0]).toEqual({ url: 'send', body: { role: p.role, login: p.login } })
    expect(posts[2]).toEqual({ url: 'verify', body: { role: p.role, challengeId: CHALLENGE, code: '222222' } })
  })
}
