// End to end: support tickets (#590).
//
//   a parent asks the help chat → is not satisfied → raises a ticket and gets its number → the WLYL team sees it with the
//   contact details and the chat, answers and marks it solved → the parent is notified, says it is not solved (reopens),
//   and closes it after the next answer. Other people, other schools and private notes stay out of view.
//
// It seeds its own schools straight into the database, so it only runs against a throwaway LOCAL database:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_help_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/support-tickets.spec.ts
import { randomUUID } from 'node:crypto'
import { test, expect as baseExpect, type APIRequestContext, type Browser } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

// In dev mode a page's first visit compiles for 10-60 s.
const expect = baseExpect.configure({ timeout: 90_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ timeout: 300_000 })

const tag = Date.now().toString(36)
const password = `E2e!${randomUUID()}aA1`
const mail = (who: string) => `ticket-${who}-${tag}@test.invalid`
let pool: Pool
const schools: number[] = []

const LOGIN = {
  admin: ['/api/auth/login', { email: mail('admin') }],
  principal: ['/api/auth/login', { email: mail('principal') }],
  otherAdmin: ['/api/auth/login', { email: mail('other') }],
  desk: ['/api/auth/login', { email: mail('desk') }],
  teacher: ['/api/teacher/auth/login', { email: mail('teacher') }],
  student: ['/api/student/auth/login', { rollNumber: `ticket-stu-${tag}` }],
  parent: ['/api/parent/auth/login', { identifier: mail('parent') }],
} as const

async function signIn(browser: Browser, baseURL: string, who: keyof typeof LOGIN) {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
  const [url, body] = LOGIN[who]
  const res = await context.request.post(url, { data: { ...body, password } })
  expect(res.status(), await res.text()).toBe(200)
  return context
}
const raise = (r: APIRequestContext, role: string, extra: object = {}) =>
  r.post('/api/support/tickets', { data: { role, category: 'other', subject: `Problem ${tag}`, description: 'Something does not work for me.', ...extra } })

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const id = async (sql: string, args: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
  const hash = await bcrypt.hash(password, 10)
  const user = (email: string, role: string, school: number | null) =>
    pool.query(`INSERT INTO users (email, password_hash, role, school_id, first_login, profile_completed, status, full_name, platform_role) VALUES ($1, $2, $3, $4, FALSE, TRUE, 'active', $5, $6)`, [email, hash, role, school, `${role} ${tag}`, role === 'platform_admin' ? 'support' : null])
  for (const n of ['a', 'b']) {
    const s = await id(`INSERT INTO schools (name, school_code) VALUES ($1, $2)`, [`Ticket School ${n} ${tag}`, `ticket-${n}-${tag}`])
    schools.push(s)
    await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [s])
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) SELECT $1, k, TRUE FROM unnest(ARRAY['student-portal','parent-portal']) k`, [s])
  }
  const [s] = schools
  await user(mail('admin'), 'school_admin', s)
  await user(mail('principal'), 'principal', s)
  await user(mail('other'), 'school_admin', schools[1])
  await user(mail('desk'), 'platform_admin', null)
  await id(`INSERT INTO teachers (school_id, name, email, password_hash, password_changed, status) VALUES ($1, 'Ticket Teacher', $2, $3, TRUE, 'active')`, [s, mail('teacher'), hash])
  const student = await id(`INSERT INTO students (school_id, name, grade, section, roll_number, password_hash, password_changed, date_of_birth, status) VALUES ($1, 'Ticket Student', '9', 'A', $2, $3, TRUE, '2012-05-01', 'active')`, [s, `ticket-stu-${tag}`, hash])
  const parent = await id(`INSERT INTO parents (school_id, name, email, phone, password_hash, password_changed) VALUES ($1, 'Ticket Parent', $2, '9000000001', $3, TRUE)`, [s, mail('parent'), hash])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [student, parent])
})

test.afterAll(async () => {
  await pool?.query(`DELETE FROM support_tickets WHERE school_id = ANY($1)`, [schools])
  await pool?.query(`DELETE FROM users WHERE email LIKE $1`, [`ticket-%-${tag}@test.invalid`])
  await pool?.query(`DELETE FROM schools WHERE id = ANY($1)`, [schools])
  await pool?.end()
})

test('chat, ticket, answer, reopen, close', async ({ browser, baseURL }) => {
  const parent = await signIn(browser, baseURL!, 'parent')
  const desk = await signIn(browser, baseURL!, 'desk')
  const p = await parent.newPage()
  await p.goto('/parent')
  await p.getByTestId('parent-nav-help').click({ timeout: 120_000 })
  const help = p.getByTestId('portal-help-parent')

  // The chat answers from the guides, then hands over to a ticket.
  await help.getByTestId('portal-help-view-chat').click()
  await help.getByTestId('help-chat-input').fill('my payment is not showing')
  await help.getByTestId('help-chat-send').click()
  await expect(help.getByTestId('help-chat-answer').getByTestId('help-chat-guide-parent-payment-not-showing')).toBeVisible()
  await help.getByTestId('help-chat-raise-ticket').click()
  await expect(help.getByTestId('ticket-subject')).toHaveValue('my payment is not showing')
  await help.getByTestId('ticket-category').selectOption('fees')
  await help.getByTestId('ticket-description').fill('I paid 500 by UPI on Monday and it is still not there.')
  await help.getByTestId('ticket-submit').click()
  const no = (await help.getByTestId('ticket-number').textContent())!.trim()
  expect(no).toMatch(/^WLYL-\d{4,}$/)
  const id = Number(no.slice(5)) - 1000

  // The team finds it by its number, sees who to call and what was already asked.
  const d = await desk.newPage()
  await d.goto('/platform-admin/support')
  await expect(d.getByTestId('support-badge')).toBeVisible()
  await d.getByTestId('desk-search').fill(no)
  await d.getByTestId(`desk-ticket-${id}`).click()
  await expect(d.getByTestId('desk-contact')).toContainText('9000000001')
  await expect(d.getByText('What they asked the help chat (1)')).toBeVisible()
  await d.getByTestId('desk-resolve').click()
  await expect(d.getByTestId('desk-error')).toContainText('Write what you did')
  await d.getByTestId('desk-internal').check()
  await d.getByTestId('desk-message').fill('Secret note for the team')
  await d.getByTestId('desk-send').click()
  await expect(d.getByTestId('desk-detail')).toContainText('Secret note for the team')
  await d.getByTestId('desk-message').fill('The school has approved your payment.')
  await d.getByTestId('desk-resolve').click()
  await expect(d.getByTestId('desk-detail').getByTestId('desk-status')).toHaveText('Resolved')

  // The parent is told, does not see the private note, and it is not solved.
  const { rows } = await pool.query(`SELECT title, message FROM notifications WHERE type = 'support_ticket' AND school_id = $1`, [schools[0]])
  expect(rows).toHaveLength(1)
  await help.getByTestId('ticket-open-created').click()
  await expect(help.getByTestId('ticket-view')).toContainText('The school has approved your payment.')
  await expect(help.getByTestId('ticket-view')).not.toContainText('Secret note')
  await help.getByTestId('ticket-reply').fill('It is still not there.')
  await help.getByTestId('ticket-reply-send').click()
  await expect(help.getByTestId('ticket-confirm')).toHaveCount(0)
  expect((await pool.query(`SELECT status FROM support_tickets WHERE id = $1`, [id])).rows[0].status).toBe('open')

  // Answered again; the parent closes it.
  expect((await desk.request.patch(`/api/platform/tickets/${id}`, { data: { message: 'Please check now.', status: 'resolved' } })).status()).toBe(200)
  await help.getByTestId('ticket-back').click()
  await help.getByTestId(`ticket-${id}`).click()
  await help.getByTestId('ticket-confirm-solved').click()
  await expect(help.getByTestId('ticket-closed')).toBeVisible()
  expect((await parent.request.post(`/api/support/tickets/${id}`, { data: { role: 'parent', action: 'reply', message: 'hello' } })).status()).toBeGreaterThanOrEqual(400)
  await parent.close(); await desk.close()
})

test('each person sees only their own tickets; the school office shares the school’s', async ({ browser, baseURL }) => {
  const [admin, principal, other, teacher, student, desk] = await Promise.all((['admin', 'principal', 'otherAdmin', 'teacher', 'student', 'desk'] as const).map(w => signIn(browser, baseURL!, w)))
  const made = await raise(admin.request, 'school-admin', { category: 'billing', urgent: true })
  expect(made.status(), await made.text()).toBeLessThan(300)
  const { ticket } = await made.json() as { ticket: { id: number } }
  const get = (r: APIRequestContext, role: string) => r.get(`/api/support/tickets/${ticket.id}?role=${role}`).then(x => x.status())
  expect(await get(admin.request, 'school-admin')).toBe(200)
  expect(await get(principal.request, 'school-admin')).toBe(200)
  expect(await get(other.request, 'school-admin')).toBe(404)
  expect(await get(teacher.request, 'teacher')).toBe(404)
  expect(await get(student.request, 'student')).toBe(404)
  expect(await get(teacher.request, 'school-admin')).toBe(401)
  expect(((await (await teacher.request.get('/api/support/tickets?role=teacher')).json()) as { tickets: unknown[] }).tickets).toHaveLength(0)

  // Not signed in, wrong role, or not the WLYL team.
  const anon = await browser.newContext({ baseURL: baseURL! })
  expect((await anon.request.get('/api/support/tickets?role=parent')).status()).toBe(401)
  for (const r of [anon, admin, teacher]) for (const url of ['/api/platform/tickets', `/api/platform/tickets/${ticket.id}`, '/api/platform/ai-reports']) expect((await r.request.get(url)).status(), url).toBeGreaterThanOrEqual(401)

  // A student is never asked for a phone number, a teacher's billing ticket becomes a general one, and a bad ticket is refused.
  const st = await raise(student.request, 'student', { phone: '9000000009' })
  expect(st.status(), await st.text()).toBeLessThan(300)
  expect((await pool.query(`SELECT phone FROM support_tickets WHERE id = $1`, [((await st.json()) as { ticket: { id: number } }).ticket.id])).rows[0].phone).toBeNull()
  const billing = await raise(teacher.request, 'teacher', { category: 'billing' })
  expect(((await billing.json()) as { ticket: { category: string } }).ticket.category).toBe('other')
  expect((await raise(teacher.request, 'teacher', { subject: 'x' })).status()).toBe(400)

  // A reported AI answer reaches the team and leaves the list once checked.
  const report = await student.request.post('/api/help/report', { data: { role: 'student', question: `Q ${tag}`, answer: 'A wrong answer', reason: 'wrong' } })
  expect(report.status(), await report.text()).toBeLessThan(300)
  const list = async () => ((await (await desk.request.get('/api/platform/ai-reports')).json()) as { reports: { kind: string; id: number; question: string }[] }).reports.find(r => r.question === `Q ${tag}`)
  const row = await list()
  expect(row).toBeTruthy()
  expect((await desk.request.patch('/api/platform/ai-reports', { data: { kind: row!.kind, id: row!.id } })).status()).toBe(200)
  expect(await list()).toBeUndefined()
  await pool.query(`DELETE FROM help_ai_reports WHERE question = $1`, [`Q ${tag}`])
  await Promise.all([admin, principal, other, teacher, student, desk, anon].map(c => c.close()))
})
