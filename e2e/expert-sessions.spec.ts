// End to end: Psychologist sessions and online tuitions (#666) through the real APIs, with real logins, a stand-in
// Cashfree server and no browser.
//
//   WLYL staff add a psychologist and a tutor → each sets a password from the invite, accepts the rules and adds
//   free times or a batch → nobody shows to parents until every check is done → the parent books, pays on the
//   stand-in Cashfree page, and a signed webhook confirms it and pays the psychologist their share → the child sees
//   the session → a bad signature changes nothing → cancelling 24 hours ahead is refunded, later is not, and the
//   psychologist cancelling is always refunded → WLYL marks the refund → tuition: a tutor at the child's own school
//   is hidden, a month is paid, the last seat can't be taken twice, the class link reaches the child, and closing
//   the batch marks a refund → the school switches it off.
//
// It seeds its own school and users straight into the database, so it only runs against a throwaway LOCAL
// database and refuses anything else. The app must use the same database and point Cashfree at this spec:
//   CASHFREE_APP_ID=e2e-app CASHFREE_SECRET_KEY=e2e-cashfree-secret CASHFREE_API_BASE=http://127.0.0.1:3499/pg
//   E2E_LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/expert-sessions.spec.ts
import { test, expect, request as pwRequest, type APIRequestContext } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { createHmac } from 'node:crypto'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const CF_PORT = Number(process.env.E2E_FAKE_CASHFREE_PORT ?? 3499)
const CF_SECRET = process.env.E2E_CASHFREE_SECRET ?? 'e2e-cashfree-secret'
const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const EXPERT_PASSWORD = 'Expert-Pass-12345'
const ids = { school: 0, student: 0, student2: 0, parent: 0, parent2: 0, psych: 0, tutor: 0, batch: 0 }
const who = {
  platform: `e2e-exp-platform-${RUN}@test.invalid`, roll: `e2e-exp-${RUN}`, roll2: `e2e-exp2-${RUN}`,
  parent: `e2e-exp-parent-${RUN}@test.invalid`, parent2: `e2e-exp-parent2-${RUN}@test.invalid`,
  psych: `e2e-psych-${RUN}@test.invalid`, tutor: `e2e-tutor-${RUN}@test.invalid`,
}
let pool: Pool
let admin: APIRequestContext, psych: APIRequestContext, tutor: APIRequestContext
let parent: APIRequestContext, parent2: APIRequestContext, student: APIRequestContext

// ---- Stand-in Cashfree: payment links, their orders, cancel, and Easy Split ----
type Link = { link_id: string; link_url: string; link_status: string; link_amount: number; link_amount_paid: number; order?: string }
const links = new Map<string, Link>()
const splits: { orderId: string; body: { split: { vendor_id: string; percentage: number }[] } }[] = []
const authFailures: string[] = []
let cf: Server

function startCashfree() {
  cf = createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      const send = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      if (req.headers['x-client-id'] !== 'e2e-app' || req.headers['x-client-secret'] !== CF_SECRET) { authFailures.push(req.url ?? ''); return send(401, { message: 'bad keys' }) }
      const url = new URL(req.url ?? '/', 'http://x')
      const parts = url.pathname.replace(/^\/pg/, '').split('/').filter(Boolean).map(decodeURIComponent)
      if (req.method === 'POST' && parts.length === 1 && parts[0] === 'links') {
        const b = JSON.parse(raw)
        const link: Link = { link_id: b.link_id, link_url: `https://payments.test.invalid/${b.link_id}`, link_status: 'ACTIVE', link_amount: b.link_amount, link_amount_paid: 0 }
        links.set(link.link_id, link)
        return send(200, link)
      }
      const link = parts[0] === 'links' ? links.get(parts[1]) : undefined
      if (parts[0] === 'links' && !link) return send(404, { message: 'no such link' })
      if (req.method === 'GET' && parts.length === 2 && link) return send(200, link)
      if (req.method === 'GET' && parts[2] === 'orders' && link) {
        return send(200, link.order ? [{ order_id: link.order, order_amount: link.link_amount, order_status: 'PAID' }] : [])
      }
      if (req.method === 'POST' && parts[2] === 'cancel' && link) { link.link_status = 'CANCELLED'; return send(200, link) }
      if (req.method === 'POST' && parts[0] === 'easy-split' && parts[3] === 'split') { splits.push({ orderId: parts[2], body: JSON.parse(raw) }); return send(200, { status: 'OK' }) }
      send(404, { message: 'not found' })
    })
  })
  return new Promise<void>(resolve => cf.listen(CF_PORT, '127.0.0.1', resolve))
}

/** The parent pays on Cashfree's page. */
function pay(payUrl: string) {
  const link = links.get(payUrl.split('/').pop()!)!
  link.link_status = 'PAID'; link.link_amount_paid = link.link_amount; link.order = `order_${link.link_id}`
  return link
}
function webhookHeaders(raw: string, secret = CF_SECRET) {
  const ts = `${Math.floor(Date.now() / 1000)}`
  return { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': createHmac('sha256', secret).update(ts + raw).digest('base64') }
}

async function signIn(baseURL: string, url: string, data: Record<string, string>) {
  const ctx = await pwRequest.newContext({ baseURL })
  const res = await ctx.post(url, { data })
  expect(res.status(), `${url} → ${await res.text()}`).toBe(200)
  return ctx
}
const inMinutes = (min: number) => new Date(Math.ceil((Date.now() + min * 60_000) / 60_000) * 60_000).toISOString()
const bookingRow = async (id: number) => (await pool.query<{ status: string }>(`SELECT status FROM expert_bookings WHERE id = $1`, [id])).rows[0]

test.beforeAll(async () => {
  await startCashfree()
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  ids.school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Experts ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [ids.school])
  for (const f of ['student-portal', 'parent-portal', 'expert-sessions', 'tuitions']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [ids.school, f])
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '9', 'A')`, [ids.school])
  for (const [key, roll, name, n] of [['student', who.roll, 'Kiran Test', 7], ['student2', who.roll2, 'Asha Test', 8]] as const) {
    ids[key] = (await pool.query<{ id: number }>(
      `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
       VALUES ($1, $2, '9', 'A', $3, $4, $5, TRUE, '2011-05-01', 'active') RETURNING id`, [ids.school, name, roll, n, hash])).rows[0].id
  }
  for (const [key, email, digit, child] of [['parent', who.parent, '8', ids.student], ['parent2', who.parent2, '7', ids.student2]] as const) {
    ids[key] = (await pool.query<{ id: number }>(
      `INSERT INTO parents (school_id, name, email, phone, password_hash, password_changed, date_of_birth) VALUES ($1, 'Parent Test', $2, $3, $4, TRUE, '1985-03-01') RETURNING id`,
      [ids.school, email, `${digit}${RUN.padStart(9, '0')}`, hash])).rows[0].id
    await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [child, ids[key]])
  }
  await pool.query(
    `INSERT INTO users (email, school_code, password_hash, role, platform_role, first_login, profile_completed, status, full_name)
     VALUES ($1, $2, $3, 'platform_admin', 'founder', FALSE, TRUE, 'active', 'E2E platform')`, [who.platform, `E2E-platform_admin-x${RUN}`, hash])
})

test.afterAll(async () => {
  for (const c of [admin, psych, tutor, parent, parent2, student]) await c?.dispose()
  await pool?.end()
  await new Promise(resolve => cf?.close(resolve))
})

test('WLYL staff add a psychologist and a tutor, who set a password and get ready', async ({ baseURL }) => {
  admin = await signIn(baseURL!, '/api/auth/login', { email: who.platform, password: PASSWORD })
  const add = async (data: Record<string, unknown>) => {
    const res = await admin.post('/api/platform/experts', { data })
    expect(res.status(), await res.text()).toBe(201)
    return res.json() as Promise<{ id: number; inviteUrl: string }>
  }
  const p = await add({ kind: 'psychologist', name: 'Dr Meera Rao', email: who.psych, phone: null, qualification: 'MPhil Clinical Psychology', subjects: [], rciNumber: 'A12345' })
  const t = await add({ kind: 'tutor', name: 'Ravi Kumar', email: who.tutor, phone: null, qualification: 'MSc Maths, BEd', subjects: ['Maths'], rciNumber: null })
  ids.psych = p.id; ids.tutor = t.id
  expect((await admin.post('/api/platform/experts', { data: { kind: 'tutor', name: 'Again', email: who.tutor, phone: null, qualification: null, subjects: [], rciNumber: null } })).status()).toBe(409)

  // Approving needs the police check first.
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { status: 'approved' } })).status()).toBe(400)

  for (const [invite, email] of [[p.inviteUrl, who.psych], [t.inviteUrl, who.tutor]] as const) {
    const token = new URL(invite).searchParams.get('token')!
    const anon = await pwRequest.newContext({ baseURL })
    expect((await anon.post('/api/expert/auth/set-password', { data: { token, password: 'short' } })).status()).toBe(400)
    expect((await anon.post('/api/expert/auth/set-password', { data: { token, password: EXPERT_PASSWORD } })).status()).toBe(200)
    expect((await anon.post('/api/expert/auth/set-password', { data: { token, password: EXPERT_PASSWORD } })).status()).toBe(400)
    expect((await anon.post('/api/expert/auth/login', { data: { email, password: 'wrong-password-1' } })).status()).toBe(401)
    await anon.dispose()
  }
  psych = await signIn(baseURL!, '/api/expert/auth/login', { email: who.psych, password: EXPERT_PASSWORD })
  tutor = await signIn(baseURL!, '/api/expert/auth/login', { email: who.tutor, password: EXPERT_PASSWORD })

  const me = await (await psych.get('/api/expert/me')).json()
  expect(me.blockers).toEqual(expect.arrayContaining(['Not approved yet', 'Expert has not accepted the WLYL expert rules']))
  for (const c of [psych, tutor]) expect((await c.patch('/api/expert/me', { data: { acceptRules: true } })).status()).toBe(200)
  expect((await psych.patch('/api/expert/me', { data: { bio: 'Exam stress and sleep.', languages: ['English', 'Telugu'], defaultMeetingLink: 'http://insecure.test.invalid' } })).status()).toBe(400)
  expect((await psych.patch('/api/expert/me', { data: { bio: 'Exam stress and sleep.', languages: ['English', 'Telugu'], defaultMeetingLink: 'https://meet.test.invalid/meera' } })).status()).toBe(200)

  // A psychologist can't make batches; a tutor's doubt session is always one hour (#671).
  expect((await tutor.post('/api/expert/slots', { data: { startsAt: [inMinutes(3 * 24 * 60)], minutes: 45 } })).status()).toBe(400)
  expect((await tutor.post('/api/expert/slots', { data: { startsAt: [inMinutes(3 * 24 * 60)], minutes: 60 } })).status()).toBe(200)
  const slots = await psych.post('/api/expert/slots', { data: { startsAt: [inMinutes(3 * 24 * 60), inMinutes(4 * 24 * 60), inMinutes(5 * 60), inMinutes(6 * 24 * 60)], minutes: 45 } })
  expect(slots.status(), await slots.text()).toBe(200)
  expect((await psych.post('/api/expert/slots', { data: { startsAt: [inMinutes(3 * 24 * 60 + 15)], minutes: 45 } })).status()).toBe(400)
  expect((await psych.post('/api/expert/slots', { data: { startsAt: [inMinutes(20)], minutes: 45 } })).status()).toBe(400)

  const batch = { title: 'Class 9 Maths', subject: 'Maths', grades: ['9'], days: ['mon', 'wed'], startTime: '17:00', minutes: 60, monthlyFeeRupees: 1500, seats: 1, joinLink: 'https://meet.test.invalid/ravi', description: 'Algebra and geometry.' }
  expect((await psych.post('/api/expert/batches', { data: batch })).status()).toBe(403)
  expect((await tutor.post('/api/expert/batches', { data: { ...batch, seats: 26 } })).status()).toBe(400)
  const made = await tutor.post('/api/expert/batches', { data: batch })
  expect(made.status(), await made.text()).toBe(201)
  ids.batch = (await made.json()).id
})

test('nobody shows to parents until every check is done', async ({ baseURL }) => {
  parent = await signIn(baseURL!, '/api/parent/auth/login', { identifier: who.parent, password: PASSWORD })
  parent2 = await signIn(baseURL!, '/api/parent/auth/login', { identifier: who.parent2, password: PASSWORD })
  const listed = async () => (await (await parent.get('/api/parent/experts')).json()).psychologists as { id: number }[]
  expect((await listed()).some(e => e.id === ids.psych)).toBe(false)

  // #671: approval also needs the photo ID, the degree and the years of experience checked. No ID number is stored.
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { policeVerified: true, rciVerified: true, sessionFeeRupees: 800, status: 'approved' } })).status()).toBe(400)
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { idNumber: '1234 5678 9012' } })).status()).toBe(400)
  const checks = { idChecked: true, qualificationChecked: true, experienceYears: 8, experienceChecked: true }
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { policeVerified: true, rciVerified: true, sessionFeeRupees: 800, ...checks, status: 'approved' } })).status()).toBe(200)
  expect((await listed()).some(e => e.id === ids.psych)).toBe(false) // still no vendor account for the payout
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { vendorId: 'meera_vendor' } })).status()).toBe(200)
  const shown = (await listed()).find(e => e.id === ids.psych) as unknown as { title: string; slots: { id: number; startsAt: string }[] }
  expect(shown.title).toBe('Clinical psychologist (RCI registered)')
  expect(shown.slots).toHaveLength(4)

  // The tutor teaches at this school, so their batch is hidden from its families and refused.
  expect((await admin.patch(`/api/platform/experts/${ids.tutor}`, { data: { policeVerified: true, vendorId: 'ravi_vendor', teachesAtSchoolId: ids.school, sessionFeeRupees: 500, ...checks, status: 'approved' } })).status()).toBe(200)
  const tuitions = await (await parent.get(`/api/parent/tuitions?student_id=${ids.student}`)).json()
  expect(tuitions.batches.some((b: { id: number }) => b.id === ids.batch)).toBe(false)
  expect((await parent.post('/api/parent/tuitions/pay', { data: { studentId: ids.student, batchId: ids.batch, consent: true } })).status()).toBe(409)
  const hiddenTutors = await (await parent.get(`/api/parent/experts?kind=tutor&student_id=${ids.student}`)).json()
  expect(hiddenTutors.experts.some((e: { id: number }) => e.id === ids.tutor)).toBe(false)
  expect((await admin.patch(`/api/platform/experts/${ids.tutor}`, { data: { teachesAtSchoolId: null } })).status()).toBe(200)

  // #671: the tutor's one-hour doubt session now shows under Tuitions, with their years of experience.
  const tutors = await (await parent.get(`/api/parent/experts?kind=tutor&student_id=${ids.student}`)).json()
  const t = tutors.experts.find((e: { id: number }) => e.id === ids.tutor)
  expect(t).toMatchObject({ experienceYears: 8 })
  expect(t.slots).toHaveLength(1)
  expect(t.slots[0].minutes).toBe(60)

  // #671: a one-to-one daily plan is for one student, 30, 45 or 60 minutes.
  const plan = { title: 'Daily maths, one to one', subject: 'Maths', grades: ['9'], days: ['mon', 'tue', 'wed', 'thu', 'fri'], startTime: '18:00', monthlyFeeRupees: 3000, joinLink: null, description: null, planType: 'personal' }
  expect((await tutor.post('/api/expert/batches', { data: { ...plan, minutes: 90, seats: 1 } })).status()).toBe(400)
  expect((await tutor.post('/api/expert/batches', { data: { ...plan, minutes: 45, seats: 2 } })).status()).toBe(400)
  const one = await tutor.post('/api/expert/batches', { data: { ...plan, minutes: 45, seats: 1 } })
  expect(one.status(), await one.text()).toBe(201)
  const listedPlan = (await (await parent.get(`/api/parent/tuitions?student_id=${ids.student}`)).json()).batches.find((b: { title: string }) => b.title === plan.title)
  expect(listedPlan).toMatchObject({ planType: 'personal', seatsLeft: 1, minutes: 45 })
})

let firstSlot = 0, soonSlot = 0, bookingId = 0
test('the parent books and pays, and a signed webhook confirms it and pays the psychologist', async ({ baseURL }) => {
  const { psychologists: experts } = await (await parent.get('/api/parent/experts')).json()
  const slots = (experts.find((e: { id: number }) => e.id === ids.psych).slots as { id: number; startsAt: string }[]).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  soonSlot = slots[0].id; firstSlot = slots[1].id

  // Consent is the parent's own, and only for their own child.
  expect((await parent.post('/api/parent/experts/bookings', { data: { studentId: ids.student, slotId: firstSlot, note: null, consent: false } })).status()).toBe(400)
  expect((await parent2.post('/api/parent/experts/bookings', { data: { studentId: ids.student, slotId: firstSlot, note: null, consent: true } })).status()).toBe(404)

  const res = await parent.post('/api/parent/experts/bookings', { data: { studentId: ids.student, slotId: firstSlot, note: 'Exams are close and Kiran is not sleeping.', consent: true } })
  expect(res.status(), await res.text()).toBe(201)
  const booked = await res.json()
  bookingId = booked.bookingId
  const link = links.get(booked.payUrl.split('/').pop())!
  expect(link.link_amount).toBe(800)
  expect((await parent2.post('/api/parent/experts/bookings', { data: { studentId: ids.student2, slotId: firstSlot, note: null, consent: true } })).status()).toBe(409)

  // Not paid yet: "I've paid" changes nothing.
  expect((await (await parent.get(`/api/parent/experts/payments/${booked.paymentId}`)).json())).toMatchObject({ state: 'not_paid' })
  expect((await bookingRow(bookingId)).status).toBe('pending_payment')

  pay(booked.payUrl)
  const raw = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: link.link_id, link_status: 'PAID' } })
  const anon = await pwRequest.newContext({ baseURL })
  expect((await anon.post('/api/experts/cashfree/webhook', { data: raw, headers: webhookHeaders(raw, 'not-the-secret') })).status()).toBe(401)
  expect((await bookingRow(bookingId)).status).toBe('pending_payment')
  const hook = await anon.post('/api/experts/cashfree/webhook', { data: raw, headers: webhookHeaders(raw) })
  expect(hook.status(), await hook.text()).toBe(200)
  expect((await anon.post('/api/experts/cashfree/webhook', { data: raw, headers: webhookHeaders(raw) })).status()).toBe(200) // Cashfree retries
  await anon.dispose()

  expect((await bookingRow(bookingId)).status).toBe('confirmed')
  expect(splits).toHaveLength(1)
  expect(splits[0]).toMatchObject({ orderId: `order_${link.link_id}`, body: { split: [{ vendor_id: 'meera_vendor', percentage: 80 }] } })
  const { rows: [p] } = await pool.query(`SELECT status, split_status, commission_paise FROM expert_payments WHERE id = $1`, [booked.paymentId])
  expect(p).toMatchObject({ status: 'paid', split_status: 'done', commission_paise: 16000 })

  const mine = await (await parent.get(`/api/parent/experts/bookings?student_id=${ids.student}`)).json()
  expect(mine.bookings[0]).toMatchObject({ id: bookingId, status: 'confirmed', joinLink: null, canCancel: true, refundIfCancelled: true })

  // The psychologist sees the child's first name, class and the note, never the surname or the parent.
  const seen = JSON.stringify(await (await psych.get('/api/expert/bookings')).json())
  expect(seen).toContain('Kiran'); expect(seen).toContain('not sleeping')
  expect(seen).not.toContain('Kiran Test'); expect(seen).not.toContain(who.parent)

  student = await signIn(baseURL!, '/api/student/auth/login', { rollNumber: who.roll, password: PASSWORD })
  const schedule = await (await student.get('/api/student/experts')).json()
  expect(schedule.sessions).toHaveLength(1)
  expect(schedule.sessions[0]).toMatchObject({ expert: 'Dr Meera Rao', joinLink: null })
})

test('cancelling: early is refunded, late is not, and the psychologist cancelling always is', async () => {
  // Late: the session is in about 5 hours, so a paid cancel gets no refund.
  const late = await (await parent.post('/api/parent/experts/bookings', { data: { studentId: ids.student, slotId: soonSlot, note: null, consent: true } })).json()
  pay(late.payUrl)
  expect((await (await parent.get(`/api/parent/experts/payments/${late.paymentId}`)).json()).state).toBe('paid')
  const lateList = await (await parent.get(`/api/parent/experts/bookings?student_id=${ids.student}`)).json()
  expect(lateList.bookings.find((b: { id: number }) => b.id === late.bookingId)).toMatchObject({ refundIfCancelled: false })
  expect((await parent.post(`/api/parent/experts/bookings/${late.bookingId}/cancel`)).status()).toBe(200)
  expect((await bookingRow(late.bookingId)).status).toBe('cancelled')

  // Early: three days ahead, so the family gets the money back.
  expect((await parent.post(`/api/parent/experts/bookings/${bookingId}/cancel`)).status()).toBe(200)
  expect((await bookingRow(bookingId)).status).toBe('refund_due')
  expect((await parent.post(`/api/parent/experts/bookings/${bookingId}/cancel`)).status()).toBe(409)

  // An unpaid booking cancels its payment link; the freed time can be booked again.
  const unpaid = await (await parent2.post('/api/parent/experts/bookings', { data: { studentId: ids.student2, slotId: firstSlot, note: null, consent: true } })).json()
  expect((await parent2.post(`/api/parent/experts/bookings/${unpaid.bookingId}/cancel`)).status()).toBe(200)
  expect(links.get(unpaid.payUrl.split('/').pop())!.link_status).toBe('CANCELLED')

  // The psychologist cancels a paid session: full refund, and the parent is told.
  const rebook = await (await parent2.post('/api/parent/experts/bookings', { data: { studentId: ids.student2, slotId: firstSlot, note: null, consent: true } })).json()
  pay(rebook.payUrl)
  await parent2.get(`/api/parent/experts/payments/${rebook.paymentId}`)
  expect((await psych.patch(`/api/expert/bookings/${rebook.bookingId}`, { data: { action: 'complete' } })).status()).toBe(409) // not started yet
  expect((await psych.patch(`/api/expert/bookings/${rebook.bookingId}`, { data: { action: 'cancel', reason: 'Unwell' } })).status()).toBe(200)
  expect((await bookingRow(rebook.bookingId)).status).toBe('refund_due')
  const { rows: told } = await pool.query(`SELECT 1 FROM notifications WHERE recipient_parent_id = $1 AND type = 'expert_booking_cancelled'`, [ids.parent2])
  expect(told).toHaveLength(1)

  // WLYL refunds in the Cashfree dashboard, then marks it.
  const { payments } = await (await admin.get('/api/platform/experts/payments')).json()
  const due = payments.filter((p: { refund: string; bookingId: number }) => p.refund === 'due' && [bookingId, rebook.bookingId].includes(p.bookingId))
  expect(due.length).toBe(2)
  expect((await admin.patch(`/api/platform/experts/payments/${due[0].id}`, { data: { action: 'refunded', note: 'Refunded in Cashfree' } })).status()).toBe(200)
  expect((await admin.patch(`/api/platform/experts/payments/${due[0].id}`, { data: { action: 'refunded' } })).status()).toBe(409)
})

test('tuition: pay a month, the last seat goes once, the child gets the link, closing marks a refund', async () => {
  const list = await (await parent.get(`/api/parent/tuitions?student_id=${ids.student}`)).json()
  expect(list.batches.find((b: { id: number }) => b.id === ids.batch)).toMatchObject({ seatsLeft: 1, enrolment: null, tutor: 'Ravi Kumar' })

  // One seat: while the first family's seat is held or paid, the second family can't take it.
  const a = await parent.post('/api/parent/tuitions/pay', { data: { studentId: ids.student, batchId: ids.batch, consent: true } })
  expect(a.status(), await a.text()).toBe(201)
  const first = await a.json()
  expect(links.get(first.payUrl.split('/').pop())!.link_amount).toBe(1500)
  expect((await parent2.post('/api/parent/tuitions/pay', { data: { studentId: ids.student2, batchId: ids.batch, consent: true } })).status()).toBe(409) // seat held
  pay(first.payUrl)
  expect((await (await parent.get(`/api/parent/experts/payments/${first.paymentId}`)).json()).state).toBe('paid')
  expect(splits.at(-1)).toMatchObject({ body: { split: [{ vendor_id: 'ravi_vendor', percentage: 80 }] } })
  expect((await parent2.post('/api/parent/tuitions/pay', { data: { studentId: ids.student2, batchId: ids.batch, consent: true } })).status()).toBe(409) // full

  const after = await (await parent.get(`/api/parent/tuitions?student_id=${ids.student}`)).json()
  expect(after.batches.find((b: { id: number }) => b.id === ids.batch).enrolment).toMatchObject({ status: 'active', active: true })
  const classes = (await (await student.get('/api/student/experts')).json()).classes
  expect(classes).toEqual([expect.objectContaining({ title: 'Class 9 Maths', joinLink: 'https://meet.test.invalid/ravi' })])
  const roster = JSON.stringify(await (await tutor.get('/api/expert/batches')).json())
  expect(roster).toContain('Kiran'); expect(roster).not.toContain('Kiran Test')

  // The tutor closes the batch: the family who paid this month is marked for refund and told.
  expect((await tutor.patch(`/api/expert/batches/${ids.batch}`, { data: { close: true } })).status()).toBe(200)
  const { rows: [en] } = await pool.query(`SELECT status FROM tuition_enrolments WHERE id = $1`, [first.enrolmentId])
  expect(en.status).toBe('refund_due')
  const { rows: told } = await pool.query(`SELECT 1 FROM notifications WHERE recipient_parent_id = $1 AND type = 'expert_tuition_closed'`, [ids.parent])
  expect(told).toHaveLength(1)
  expect((await (await student.get('/api/student/experts')).json()).classes).toEqual([])
})

test('signed-out callers, other experts and suspended experts are refused', async ({ baseURL }) => {
  const anon = await pwRequest.newContext({ baseURL })
  for (const url of ['/api/expert/me', '/api/expert/bookings', '/api/platform/experts', '/api/student/experts', '/api/parent/experts']) {
    expect((await anon.get(url)).status(), url).toBe(401)
  }
  await anon.dispose()
  // A tutor can't act on the psychologist's booking, and a parent can't use the staff API.
  expect((await tutor.patch(`/api/expert/bookings/${bookingId}`, { data: { action: 'complete' } })).status()).toBe(404)
  expect((await parent.get('/api/platform/experts')).status()).toBe(401)
  // Suspending signs the expert out and hides them.
  expect((await admin.patch(`/api/platform/experts/${ids.psych}`, { data: { status: 'suspended' } })).status()).toBe(200)
  expect((await psych.get('/api/expert/me')).status()).toBe(401)
  expect(((await (await parent.get('/api/parent/experts')).json()).psychologists as { id: number }[]).some(e => e.id === ids.psych)).toBe(false)
  expect(authFailures).toEqual([])
})

test('when the school switches it off, booking stops but families keep what they paid for', async () => {
  await pool.query(`UPDATE school_feature_overrides SET enabled = FALSE WHERE school_id = $1 AND feature_key IN ('expert-sessions', 'tuitions')`, [ids.school])
  await expect.poll(async () => (await parent.get('/api/parent/experts')).status(), { timeout: 60_000 }).toBe(403)
  await expect.poll(async () => (await parent.get(`/api/parent/tuitions?student_id=${ids.student}`)).status(), { timeout: 60_000 }).toBe(403)
  expect((await parent.get(`/api/parent/experts/bookings?student_id=${ids.student}`)).status()).toBe(200)
})
