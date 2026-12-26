import { test, expect, type Page, type Route } from '@playwright/test'
import jwt from 'jsonwebtoken'
import { JWT_SECRET, COOKIE_TEACHER, COOKIE_ADMIN, COOKIE_STUDENT, COOKIE_PARENT } from '../lib/auth-constants'
import { schoolPermissionsFor } from '../lib/school/roles'

// Slow, lost and failing connections (#628). Every API reply is faked in the browser, so no database is needed.
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000'
const SCHOOL = 990628
test.describe.configure({ timeout: 90_000 })

const PORTALS = {
  teacher: { ready: '#teacher-content', cookie: COOKIE_TEACHER, me: '/api/teacher/auth/me', person: { id: 1, name: 'Test Teacher', email: 't@test.invalid', school_id: SCHOOL, school_name: 'Test School', class_teacher_assignments: [], role: 'teacher' } },
  student: { ready: '#student-content', cookie: COOKIE_STUDENT, me: '/api/student/auth/me', person: { id: 1, name: 'Test Student', school_id: SCHOOL, school_name: 'Test School', grade: '5', section: 'A', roll_number: 'x-1', role: 'student' } },
  parent: { ready: '#parent-content, [data-testid="parent-no-children"]', cookie: COOKIE_PARENT, me: '/api/parent/auth/me', person: { id: 1, name: 'Test Parent', school_id: SCHOOL, children: [], role: 'parent' } },
  'school-admin': { ready: '[data-testid="academic-year-badge"], [data-testid="nav-search"]', cookie: COOKIE_ADMIN, me: '/api/auth/me', person: { id: 1, email: 'a@test.invalid', role: 'school_admin', permissions: schoolPermissionsFor('school_admin'), school_id: SCHOOL, school_name: 'Test School' } },
} as const
type Portal = keyof typeof PORTALS

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
type Handler = (route: Route, path: string, method: string) => Promise<unknown> | undefined

async function open(page: Page, portal: Portal, handler: Handler = () => undefined, query = '') {
  const p = PORTALS[portal]
  const token = jwt.sign({ userId: 1, teacherId: 1, studentId: 1, parentId: 1, schoolId: SCHOOL, role: p.person.role, tv: 0, sid: 'e2e-628', passwordChanged: true }, JWT_SECRET, { expiresIn: '1h' })
  await page.context().addCookies([{ name: p.cookie, value: token, url: BASE }])
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const own = handler(route, path, route.request().method())
    if (own) return own
    if (path === p.me) return json(route, p.person)
    if (path.endsWith('/subscription')) return json(route, { tier: 'premium' })
    if (path === '/api/school/enabled-features') return json(route, { enabled: ['attendance', 'exams', 'staff', 'students'] })
    if (path === '/api/plan/status') return json(route, { locked: false, plan_status: 'active', school_id: SCHOOL, role: p.person.role })
    if (path === `/api/schools/${SCHOOL}`) return json(route, { id: SCHOOL, name: 'Test School' })
    return json(route, [])
  })
  await page.goto(`/${portal}${query}`)
}

for (const portal of Object.keys(PORTALS) as Portal[]) {
  test(`${portal}: a server failure at start offers a retry and does not sign the person out`, async ({ page }) => {
    let broken = true
    await open(page, portal, (route, path) => (broken && path === PORTALS[portal].me ? json(route, { error: 'relation "users" does not exist' }, 500) : undefined))
    await expect(page.getByTestId('page-error')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('body')).not.toContainText(/relation|postgres|database/i)
    expect(new URL(page.url()).pathname).toBe(`/${portal}`)
    broken = false
    await page.getByTestId('error-reload').click()
    await expect(page.locator(PORTALS[portal].ready)).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('page-error')).toBeHidden()
    expect(new URL(page.url()).pathname).toBe(`/${portal}`)
  })
}

test('school admin: a failed plan check never says "No Plan Assigned"', async ({ page }) => {
  await open(page, 'school-admin', (route, path) => (path.endsWith('/subscription') ? json(route, { error: 'Internal server error' }, 500) : undefined))
  await expect(page.getByTestId('page-error')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('No Plan Assigned')).toHaveCount(0)
})

test('offline: a notice shows without covering the page, and a waiting load finishes on reconnect', async ({ page, context }) => {
  await open(page, 'teacher')
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  await context.setOffline(true)
  await expect(page.getByTestId('connection-offline')).toBeVisible()
  // Bars such as "Save attendance" move up by this much.
  await expect.poll(() => page.evaluate(() => parseInt(document.documentElement.style.getPropertyValue('--connection-bar')) || 0)).toBeGreaterThan(20)
  // The screen underneath still takes clicks.
  const box = await page.locator('#teacher-content').boundingBox()
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#teacher-content'), [box!.x + 20, box!.y + 60])).toBe(true)

  await page.unrouteAll()
  let served = 0
  await page.route('**/api/classes?probe=1', route => { served++; return served === 1 ? route.abort('internetdisconnected') : json(route, [{ id: 7 }]) })
  const waiting = page.evaluate(() => fetch('/api/classes?probe=1').then(r => r.json()))
  await page.waitForTimeout(500)
  expect(served).toBe(1)
  await context.setOffline(false)
  await expect(page.getByTestId('connection-back-online')).toBeVisible()
  expect(await waiting).toEqual([{ id: 7 }])
})

test('offline: several parts of a page asking for the same data all get it on reconnect', async ({ page, context }) => {
  let online = true
  let served = 0
  await open(page, 'teacher', (route, path) => (path === '/api/shared' ? (online ? (served++, json(route, [7])) : route.abort('internetdisconnected')) : undefined))
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  online = false
  await context.setOffline(true)
  const all = page.evaluate(() => Promise.all([1, 2, 3].map(() => fetch('/api/shared').then(r => r.json()).catch((e: Error) => e.message))))
  await page.waitForTimeout(500)
  online = true
  await context.setOffline(false)
  expect(await all).toEqual([[7], [7], [7]])
  expect(served).toBe(1)
})

test('a load the server is too busy for is tried again by itself', async ({ page }) => {
  let asked = 0
  await open(page, 'teacher', (route, path) => (path === '/api/busy' ? (++asked === 1 ? json(route, { error: 'We are very busy right now. Please try again in a moment.' }, 503) : json(route, [7])) : undefined))
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  expect(await page.evaluate(() => fetch('/api/busy').then(r => r.json()))).toEqual([7])
  expect(asked).toBe(2)
  await expect(page.getByTestId('connection-load-failed')).toBeHidden()
})

test('a save that loses its connection is sent once and the person is told', async ({ page }) => {
  let sent = 0
  await open(page, 'teacher', (route, path) => (path === '/api/probe' ? (sent++, route.abort('connectionreset')) : undefined))
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  const result = await page.evaluate(() => fetch('/api/probe', { method: 'POST', body: '{}' }).then(async r => ({ ok: r.ok, body: await r.json() })))
  expect(result.ok).toBe(false)
  expect(result.body.code).toBe('NETWORK')
  await expect(page.getByText('The connection dropped before we got a reply', { exact: false })).toBeVisible()
  expect(sent).toBe(1)
})

const CHILD = { id: 3, name: 'Test Child', school_id: SCHOOL, grade: '5', section: 'A', roll_number: 'x-3', school_name: 'Test School' }
const FEES = {
  ledger: [{ id: 9, category_name: 'Tuition', period_label: 'June', frequency: 'monthly', amount_due: 500, amount_paid: 0, balance: 500, due_date: '2026-06-10', status: 'pending' }],
  payments: [], waivers: [], summary: { total_due: 500, total_paid: 0, total_waived: 0, total_outstanding: 500, overdue_count: 0 },
}
const parentReplies = (route: Route, path: string) => {
  if (path === PORTALS.parent.me) return json(route, { ...PORTALS.parent.person, school_name: 'Test School', children: [CHILD] })
  if (path === '/api/school/enabled-features') return json(route, { enabled: ['fee-management', 'online-payments', 'fees'] })
  if (path === '/api/parent/child-summary') return json(route, { upcoming_exams: [], released_results: [], unacknowledged_count: 0, attendance_pct: null })
  if (path === '/api/academic-year/current') return json(route, { label: '2026-27' })
  if (path === '/api/parent/fees') return json(route, FEES)
  return undefined
}

test('parent: an account with no child explains itself instead of a blank page', async ({ page }) => {
  await open(page, 'parent')
  await expect(page.getByTestId('parent-no-children')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('parent-no-children-logout')).toBeVisible()
})

test('parent: a fee payment that is not recorded says so, and trying again reuses the same key', async ({ page }) => {
  const keys: string[] = []
  await open(page, 'parent', (route, path, method) => {
    if (path !== '/api/parent/fees' || method !== 'POST') return parentReplies(route, path)
    keys.push(route.request().postDataJSON().idempotency_key)
    return keys.length === 1 ? json(route, { error: 'deadlock detected in relation fee_ledger' }, 500) : json(route, { receipt_number: 'R-1', total_amount: 500, entries_count: 1 }, 201)
  }, '?tab=fees')
  await page.getByRole('button', { name: 'Pay All Pending' }).click({ timeout: 60_000 })
  await page.getByRole('button', { name: /^Continue/ }).click()
  await page.getByAltText('UPI QR Code').click({ force: true })
  await page.getByRole('button', { name: /Payment Done/ }).click()
  await page.getByPlaceholder(/^e\.g\. 4278/).fill('T123456')
  await page.getByRole('button', { name: 'Submit for Verification' }).click()
  await expect(page.getByText('Something went wrong on our side', { exact: false })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('deadlock')
  await page.getByRole('button', { name: 'Submit for Verification' }).click()
  await expect(page.getByText('R-1').first()).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[0]).toBe(keys[1])
})

test('parent: fees that fail to load never look like "nothing to pay"', async ({ page }) => {
  let broken = true
  await open(page, 'parent', (route, path) => (broken && path === '/api/parent/fees' ? json(route, { error: 'x' }, 500) : parentReplies(route, path)), '?tab=fees')
  await expect(page.getByTestId('parent-fees-failed')).toBeVisible({ timeout: 60_000 })
  broken = false
  await page.getByTestId('parent-fees-retry').click()
  await expect(page.getByText('Tuition').first()).toBeVisible()
})

test('slow internet: the person is told while they wait', async ({ page }) => {
  // The reply is held until the notice has been seen, so a busy machine cannot miss it.
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await open(page, 'teacher', (route, path) => (path === '/api/slow' ? held.then(() => json(route, [])) : undefined))
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  void page.evaluate(() => { void fetch('/api/slow') })
  await expect(page.getByTestId('connection-slow')).toBeVisible({ timeout: 20_000 })
  answer()
  await expect(page.getByTestId('connection-slow')).toBeHidden({ timeout: 5_000 })
})

test('a screen whose data fails says so and offers a reload', async ({ page }) => {
  await open(page, 'teacher', (route, path) => (path === '/api/fails' ? json(route, { error: 'Internal server error' }, 500) : undefined))
  await expect(page.locator('#teacher-content')).toBeVisible({ timeout: 60_000 })
  const body = await page.evaluate(() => fetch('/api/fails').then(r => r.json()))
  expect(body.error).toBe('Something went wrong on our side. Please try again in a moment.')
  await expect(page.getByTestId('connection-load-failed')).toBeVisible()
  await page.getByTestId('connection-dismiss').click()
  await expect(page.getByTestId('connection-load-failed')).toBeHidden()
})

test('attendance sent offline is kept on the device and goes out on reconnect (#525)', async ({ page, context }) => {
  await page.goto('/not-a-real-page')
  await expect(page.getByTestId('not-found')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw-attendance.js')
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }))
  })
  const queued = () => page.evaluate(() => new Promise<{ status: string; body: { class_id: number } }[]>((resolve, reject) => {
    const open = indexedDB.open('wlyl_offline', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const all = open.result.transaction('queue').objectStore('queue').getAll()
      all.onsuccess = () => { open.result.close(); resolve(all.result) }
    }
  }))
  await context.setOffline(true)
  const reply = await page.evaluate(() => fetch('/api/attendance', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ class_id: 42 }) }).then(async r => ({ status: r.status, body: await r.json() })))
  expect(reply.status).toBe(202)
  expect(reply.body.queued).toBe(true)
  expect((await queued()).map(q => [q.status, q.body.class_id])).toEqual([['pending', 42]])

  // Nobody is signed in here, so the server turns it down: proof it was sent, and that it is still kept.
  await context.setOffline(false)
  await page.evaluate(() => navigator.serviceWorker.ready.then(r => r.active?.postMessage({ type: 'SYNC' })))
  await expect.poll(async () => (await queued()).map(q => q.status), { timeout: 30_000 }).toEqual(['failed'])
})

test('an unknown address shows our own page', async ({ page }) => {
  await page.goto('/this/does/not/exist')
  await expect(page.getByTestId('not-found-home')).toBeVisible({ timeout: 60_000 })
})
