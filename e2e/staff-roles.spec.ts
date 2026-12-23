// End to end: WLYL staff roles (#594). Every role against the APIs it must and must not reach, its own menu, the Team
// screen (add, change, switch off) and ticket teams, owners and escalation.
//
// Seeds straight into the database, so it only runs against a throwaway LOCAL database:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_help_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/staff-roles.spec.ts
import { randomUUID } from 'node:crypto'
import { test, expect as baseExpect, type Browser, type BrowserContext } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { ROLES, STAFF_ROLES, can, type Permission, type StaffRole } from '../lib/staff/roles'

try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }

const expect = baseExpect.configure({ timeout: 90_000 })
const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ timeout: 300_000 })

const tag = Date.now().toString(36)
const password = `E2e!${randomUUID()}aA1`
const mail = (who: string) => `staff-${who}-${tag}@test.invalid`
const ids = {} as Record<StaffRole | 'none', number>
let pool: Pool
let school = 0

// A real database session without the sign-in form: ten sign-ins in a row would meet the login limit.
async function signIn(browser: Browser, baseURL: string, who: StaffRole | 'none'): Promise<BrowserContext> {
  const sid = randomUUID()
  await pool.query(`INSERT INTO user_sessions (id, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`, [sid, ids[who]])
  const value = jwt.sign({ userId: ids[who], role: 'platform_admin', firstLogin: false, profileCompleted: true, sid }, process.env.JWT_SECRET || 'wlyl-dev-only-secret-not-for-production', { expiresIn: '1h' })
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
  await context.addCookies([{ name: 'wlyl-platform', value, url: baseURL }])
  return context
}
const ticket = async (team: string, extra = '') => (await pool.query<{ id: number }>(
  `INSERT INTO support_tickets (school_id, role, raised_by, category, subject, description, team) VALUES ($1, 'school-admin', 'Office', 'other', $2, 'Details of the problem', $3) RETURNING id`, [school, `Problem ${tag} ${extra}`, team])).rows[0].id

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(password, 10)
  for (const r of [...STAFF_ROLES, 'none'] as const) {
    ids[r] = (await pool.query<{ id: number }>(
      `INSERT INTO users (email, password_hash, role, platform_role, first_login, profile_completed, status, full_name) VALUES ($1, $2, 'platform_admin', $3, FALSE, TRUE, 'active', $4) RETURNING id`,
      [mail(r), hash, r === 'none' ? null : r, `Staff ${r} ${tag}`])).rows[0].id
  }
  school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, school_code) VALUES ($1, $2) RETURNING id`, [`Staff School ${tag}`, `staff-${tag}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
})
test.afterAll(async () => {
  await pool?.query(`DELETE FROM schools WHERE id = $1`, [school])
  await pool?.query(`DELETE FROM platform_audit_log WHERE actor_id = ANY($1)`, [Object.values(ids)])
  await pool?.query(`DELETE FROM users WHERE email LIKE $1`, [`staff-%-${tag}@test.invalid`])
  await pool?.end()
})

test('each role reaches only its own APIs', async ({ browser, baseURL }) => {
  // Changes use a school or person that does not exist, or an empty body: allowed means "got past the guard", not done.
  const none = 2147483000
  const checks: [method: string, url: string, need: Permission | Permission[], data?: object][] = [
    ['GET', '/api/schools?scope=active', ['schools.view', 'logs']], ['GET', `/api/schools/${school}`, 'schools.view'],
    ['POST', '/api/schools', 'schools.add', {}], ['GET', '/api/platform/overview', 'overview'],
    ['GET', '/api/platform/demo', 'demo'], ['PUT', '/api/platform/demo', 'demo.edit', {}], ['PUT', `/api/schools/${none}`, 'schools.onboard', { name: 'x' }],
    ['PUT', `/api/schools/${none}`, 'schools.delete', { status: 'inactive' }], ['PUT', `/api/schools/${none}`, 'schools.delete', { restore: true }],
    ['DELETE', `/api/schools/${none}`, 'schools.delete'], ['PUT', `/api/schools/${none}/subscription`, 'schools.plan', {}],
    ['GET', `/api/platform/schools/${school}/details`, 'schools.view'], ['PUT', `/api/platform/schools/${none}/details`, 'schools.onboard', {}],
    ['POST', '/api/platform/schools/reset-password', 'schools.reset', {}], ['GET', '/api/platform/stats', 'schools.view'],
    ['GET', `/api/fees/categories?school_id=${school}`, 'schools.data'], ['GET', `/api/students?school_id=${school}`, 'schools.data'],
    ['GET', `/api/teachers?school_id=${school}`, 'schools.data'], ['GET', '/api/platform/renewals', 'renewals'],
    ['GET', '/api/platform/billing', 'billing'], ['GET', '/api/platform/tickets', 'tickets'],
    ['GET', '/api/platform/ai-reports', ['tickets.all', 'content']], ['GET', '/api/platform/library', 'content'],
    ['GET', '/api/platform/quiz-settings', 'content'], ['GET', '/api/platform/help', 'help'],
    ['GET', '/api/platform/pricing', ['pricing', 'schools.view']], ['PUT', '/api/platform/pricing', 'pricing', {}],
    ['POST', '/api/platform/features', 'pricing', {}], ['PATCH', '/api/platform/usage-meters', 'pricing', {}],
    ['GET', '/api/platform/usage-analytics', 'usage'], ['GET', '/api/platform/watchline', 'logs'],
    ['GET', '/api/platform/audit', 'audit'], ['POST', '/api/platform/admins', 'team', {}],
  ]
  // Compile each route once before asking for it in parallel.
  const who = Object.fromEntries(await Promise.all(([...STAFF_ROLES, 'none'] as const).map(async r => [r, await signIn(browser, baseURL!, r)]))) as Record<string, BrowserContext>
  const wrong: string[] = []
  for (const [method, url, need, data] of checks) for (const r of [...STAFF_ROLES, 'none'] as const) {
    const status = (await who[r].request.fetch(url, { method, data, timeout: 120_000 })).status()
    const allowed = r !== 'none' && can(r, need)
    // A 404 page would hide a mistyped address; the ones that do not exist here are only the changes to `none`.
    if (status >= 500 || allowed === [401, 403].includes(status) || (method === 'GET' && allowed && status !== 200)) wrong.push(`${r} ${method} ${url} ${data ? JSON.stringify(data) : ''} → ${status}`)
  }
  expect(wrong).toEqual([])
  await Promise.all(Object.values(who).map(c => c.close()))
})

test('each team opens its own workspace', async ({ browser, baseURL }) => {
  const menu: Partial<Record<StaffRole, [sees: string[], not: string[]]>> = {
    founder: [['Home', 'Demo School', 'Schools', 'Billing', 'Plans & Pricing', 'Audit Log', 'Team'], []],
    sales: [['Demo School', 'Schools', 'Renewals', 'Support Tickets'], ['Billing', 'Team', 'Plans & Pricing', 'Audit Log', 'Master Syllabus']],
    support: [['Support Tickets', 'Help Centre'], ['Renewals', 'Billing', 'Team']],
    content: [['Master Syllabus', 'Newspaper'], ['Home', 'Demo School', 'Schools', 'Renewals', 'Team']],
  }
  for (const [role, [sees, not]] of Object.entries(menu) as [StaffRole, [string[], string[]]][]) {
    const page = await (await browser.newContext({ baseURL: baseURL! })).newPage()
    await page.goto('/admin')
    await expect(async () => {
      await page.locator('input[type=email]').fill(mail(role)); await page.locator('input[type=password]').fill(password)
      await page.getByTestId('admin-login-form').locator('button[type=submit]').click()
      await expect(page).toHaveURL(u => u.pathname === ROLES[role].home, { timeout: 30_000 })
    }).toPass({ timeout: 120_000 })
    await expect(page.getByTestId('staff-role')).toHaveText(ROLES[role].label)
    const nav = page.getByRole('navigation', { name: 'Platform sections' })
    for (const s of sees) await expect(nav.getByRole('link', { name: s }), `${role} sees ${s}`).toBeVisible()
    for (const s of not) await expect(nav.getByRole('link', { name: s }), `${role} does not see ${s}`).toHaveCount(0)
    if (role !== 'founder') {
      await page.goto('/platform-admin/audit')
      await expect(page.getByTestId('no-access')).toBeVisible()
    }
    if (role === 'sales') {
      await page.goto('/platform-admin')
      await expect(page.getByRole('button', { name: 'Add School' })).toBeVisible()
      await page.goto(`/platform-admin/schools/${school}`)
      await expect(page.getByTestId('plan-read-only')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete School' })).toHaveCount(0)
      await expect(page.getByTestId('plan-assign-save')).toBeDisabled()
    }
    await page.context().close()
  }
})

test('onboarding edits a school’s details but cannot switch it off', async ({ browser, baseURL }) => {
  const onboarding = await signIn(browser, baseURL!, 'onboarding')
  const page = await onboarding.newPage()
  await page.goto(`/platform-admin/schools/${school}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
  await page.locator('input[type=tel]').first().fill('9000000077')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  await expect(page.getByText('9000000077')).toBeVisible()
  expect((await pool.query(`SELECT phone, status FROM schools WHERE id = $1`, [school])).rows[0]).toMatchObject({ phone: '9000000077', status: 'active' })
  await onboarding.close()
})

test('sales adds a school, but only without a plan', async ({ browser, baseURL }) => {
  const sales = await signIn(browser, baseURL!, 'sales')
  const add = (tier: string) => sales.request.post('/api/schools', { data: { name: `Sold School ${tag}`, email: `sold-${tag}@test.invalid`, tier } })
  try {
    expect((await add('premium')).status()).toBe(403)
    expect((await add('none')).status()).toBe(201)
    const { rows } = await pool.query(`SELECT ss.tier FROM schools s JOIN school_subscriptions ss ON ss.school_id = s.id WHERE s.name = $1`, [`Sold School ${tag}`])
    expect(rows).toEqual([{ tier: 'none' }])
  } finally {
    await pool.query(`DELETE FROM schools WHERE name = $1`, [`Sold School ${tag}`])
  }
  await sales.close()
})

test('team: add, change role, switch off; nobody goes above their level', async ({ browser, baseURL }) => {
  const [founder, manager, sales] = await Promise.all((['founder', 'manager', 'sales'] as const).map(r => signIn(browser, baseURL!, r)))
  const page = await founder.newPage()
  await page.goto('/platform-admin/team')
  await expect(page.getByTestId(`team-member-${ids.founder}`)).toContainText('(you)')
  await page.getByTestId('team-add-name').fill('New Person')
  await page.getByTestId('team-add-email').fill(mail('new'))
  await page.getByTestId('team-add-role').selectOption('onboarding')
  await page.getByTestId('team-add-submit').click()
  await expect(page.getByTestId('team-note')).toContainText('New Person was added')
  expect((await pool.query(`SELECT platform_role FROM users WHERE email = $1`, [mail('new')])).rows).toEqual([{ platform_role: 'onboarding' }])

  // The change works on the person's next request, without signing in again.
  expect((await sales.request.get('/api/platform/billing')).status()).toBe(401)
  await page.getByTestId(`team-role-${ids.sales}`).selectOption('finance')
  await page.getByRole('button', { name: 'Change role' }).click()
  await expect(page.getByTestId('team-note')).toContainText('Saved')
  expect((await sales.request.get('/api/platform/billing')).status()).toBe(200)

  const patch = (c: BrowserContext, id: number, data: object) => c.request.patch(`/api/platform/admins/${id}`, { data }).then(r => r.status())
  expect(await patch(manager, ids.finance, { status: 'inactive' })).toBe(403)
  expect(await patch(manager, ids.senior_manager, { platform_role: 'support' })).toBe(403)
  expect(await patch(manager, ids.support, { platform_role: 'founder' })).toBe(403)
  expect(await patch(manager, ids.none, { platform_role: 'support' })).toBe(403)
  expect(await patch(manager, ids.manager, { platform_role: 'founder' })).toBe(400)
  expect(await patch(founder, ids.founder, { status: 'inactive' })).toBe(400)
  expect((await manager.request.post('/api/platform/admins', { data: { full_name: 'Too High', email: mail('high'), platform_role: 'finance' } })).status()).toBe(403)
  expect((await manager.request.post(`/api/platform/admins/${ids.founder}/reset`)).status()).toBe(403)
  // People who do not manage the team get names to pick from, not emails.
  expect(JSON.stringify(await (await sales.request.get('/api/platform/admins')).json())).not.toContain('@')

  // Switched off: signed out at once, cannot sign in, and open tickets go back to the team.
  const t = await ticket('finance')
  await pool.query(`UPDATE support_tickets SET assigned_to = $2 WHERE id = $1`, [t, ids.sales])
  await page.getByTestId(`team-switch-${ids.sales}`).click()
  await page.getByRole('button', { name: 'Switch off', exact: true }).last().click()
  await expect(page.getByTestId(`team-member-${ids.sales}`)).toContainText('Switched off')
  expect((await sales.request.get('/api/platform/billing')).status()).toBe(401)
  expect((await sales.request.post('/api/auth/login', { data: { email: mail('sales'), password } })).status()).toBe(401)
  expect((await pool.query(`SELECT assigned_to FROM support_tickets WHERE id = $1`, [t])).rows[0].assigned_to).toBeNull()
  expect((await pool.query(`SELECT action FROM platform_audit_log WHERE actor_id = $1 ORDER BY id`, [ids.founder])).rows.map(r => r.action)).toEqual(['add_staff', 'change_staff', 'change_staff'])
  await Promise.all([founder, manager, sales].map(c => c.close()))
})

test('home: a decision reaches the founder; late work and unready schools are counted', async ({ browser, baseURL }) => {
  const [senior, manager, founder] = await Promise.all((['senior_manager', 'manager', 'founder'] as const).map(r => signIn(browser, baseURL!, r)))
  type Overview = { decisions: { id: number; note: string }[]; teams: { team: string; open: number; late: number }[]; setup: { id: number }[] }
  const overview = async (c: BrowserContext) => await (await c.request.get('/api/platform/overview')).json() as Overview
  const technical = async () => (await overview(founder)).teams.find(t => t.team === 'technical')!
  const before = await technical()
  const id = await ticket('technical', 'late')
  await pool.query(`UPDATE support_tickets SET updated_at = NOW() - INTERVAL '3 days' WHERE id = $1`, [id])
  expect(await technical()).toMatchObject({ open: before.open + 1, late: before.late + 1 })
  expect((await overview(founder)).setup.some(s => s.id === school)).toBe(true)

  expect((await senior.request.patch(`/api/platform/tickets/${id}`, { data: { escalated_to: 'founder', message: 'Please decide this', internal: true } })).status()).toBe(200)
  expect((await overview(manager)).decisions.some(d => d.id === id)).toBe(false)
  const forMe = async (c: BrowserContext) => ((await (await c.request.get('/api/platform/tickets?view=for_me')).json()) as { tickets: { id: number }[] }).tickets.some(t => t.id === id)
  expect([await forMe(founder), await forMe(manager)]).toEqual([true, false])
  const page = await founder.newPage()
  await page.goto('/platform-admin/home')
  await expect(page.getByTestId(`home-decision-${id}`)).toContainText('Please decide this')
  await page.getByTestId(`home-decision-${id}`).click()
  await expect(page.getByTestId('desk-detail')).toContainText(`Problem ${tag} late`)
  await Promise.all([senior, manager, founder].map(c => c.close()))
})

test('demo school: a manager adds it, support opens it from a ticket, the live site is refused', async ({ browser, baseURL }) => {
  const [manager, support] = await Promise.all((['manager', 'support'] as const).map(r => signIn(browser, baseURL!, r)))
  const { rows: kept } = await pool.query(`SELECT * FROM support_demo_school`)
  await pool.query(`DELETE FROM support_demo_school`)
  try {
    const page = await manager.newPage()
    await page.goto('/platform-admin/demo')
    await page.getByTestId('demo-edit').click()
    await page.getByTestId('demo-site').fill('https://www.welearnyoulearn.com')
    await page.getByTestId('demo-name').fill('E2E Demo School')
    await page.getByTestId('demo-school-admin-login').fill('office@demo.test'); await page.getByTestId('demo-school-admin-password').fill('made-up-1')
    await page.getByTestId('demo-parent-login').fill('parent@demo.test'); await page.getByTestId('demo-parent-password').fill('made-up-2')
    await page.getByTestId('demo-save').click()
    await expect(page.getByTestId('demo-error')).toContainText('live website')
    await page.getByTestId('demo-site').fill('https://demo.example.test/some/page')
    await page.getByTestId('demo-save').click()
    await expect(page.getByTestId('demo-login-parent')).toBeVisible()

    const id = await ticket('support', 'demo')
    const s = await support.newPage()
    await s.goto(`/platform-admin/support?ticket=${id}`)
    await s.getByTestId('desk-demo').click()
    await expect(s.getByTestId('demo-login-school-admin')).toHaveClass(/border-purple-500/)
    await expect(s.getByTestId('demo-edit')).toHaveCount(0)
    await expect(s.getByTestId('demo-login-parent')).not.toContainText('made-up-2')
    await s.getByTestId('demo-show-parent').click()
    await expect(s.getByTestId('demo-login-parent')).toContainText('made-up-2')
    await expect(s.getByTestId('demo-open-parent')).toHaveAttribute('href', 'https://demo.example.test/parent/login')
  } finally {
    await pool.query(`DELETE FROM support_demo_school`)
    for (const k of kept) await pool.query(`INSERT INTO support_demo_school (id, site_url, school_name, note, logins) VALUES (1, $1, $2, $3, $4)`, [k.site_url, k.school_name, k.note, JSON.stringify(k.logins)])
  }
  await Promise.all([manager, support].map(c => c.close()))
})

test('tickets: a team sees its own, hands over, and passes up', async ({ browser, baseURL }) => {
  const [support, finance, technical, manager] = await Promise.all((['support', 'finance', 'technical', 'manager'] as const).map(r => signIn(browser, baseURL!, r)))
  const id = await ticket('support', 'handover')
  const see = (c: BrowserContext) => c.request.get(`/api/platform/tickets/${id}`).then(r => r.status())
  const listed = async (c: BrowserContext, q = '') => ((await (await c.request.get(`/api/platform/tickets?status=all${q}`)).json()) as { tickets: { id: number }[] }).tickets.some(t => t.id === id)
  const patch = (c: BrowserContext, data: object) => c.request.patch(`/api/platform/tickets/${id}`, { data })
  expect([await see(support), await see(finance), await see(technical), await see(manager)]).toEqual([200, 404, 404, 200])
  expect([await listed(support), await listed(finance)]).toEqual([true, false])
  expect((await patch(finance, { message: 'hello' })).status()).toBe(404)

  const page = await support.newPage()
  await page.goto(`/platform-admin/support`)
  await page.getByTestId('desk-search').fill(`WLYL-${1000 + id}`)
  await page.getByTestId(`desk-ticket-${id}`).click()
  await page.getByTestId('desk-take').click()
  await expect(page.getByTestId('desk-owner')).toHaveValue(String(ids.support))
  expect(await listed(support, '&view=mine')).toBe(true)
  await page.getByTestId('desk-escalate').click()
  await expect(page.getByTestId('desk-error')).toContainText('private note')
  await page.getByTestId('desk-message').fill('The school wants a refund. Please decide.')
  await page.getByTestId('desk-escalate').click()
  await expect(page.getByTestId('desk-detail').getByTestId('desk-escalated')).toHaveText('With manager')
  expect((await pool.query(`SELECT internal FROM support_ticket_messages WHERE ticket_id = $1`, [id])).rows).toEqual([{ internal: true }])
  expect(await listed(manager, '&view=escalated')).toBe(true)

  // Another team: the owner is cleared and that team sees it. One person can also be given a ticket outside their team.
  await page.getByTestId('desk-team').selectOption('finance')
  await expect(page.getByTestId('desk-owner')).toHaveValue('')
  expect([await see(finance), await see(technical)]).toEqual([200, 404])
  expect((await patch(finance, { escalated_to: null })).status()).toBe(403)
  expect((await patch(manager, { escalated_to: null, assigned_to: ids.technical })).status()).toBe(200)
  expect(await see(technical)).toBe(200)
  expect((await patch(manager, { assigned_to: ids.none })).status()).toBe(400)
  // Handing it to a team they are not in ends their access; the change is still reported as saved.
  const gone = await patch(technical, { team: 'support' })
  expect([gone.status(), ((await gone.json()) as { ticket: unknown }).ticket]).toEqual([200, null])
  await Promise.all([support, finance, technical, manager].map(c => c.close()))
})
