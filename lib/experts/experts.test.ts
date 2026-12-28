// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_experts npx tsx --test lib/experts/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { ensureExpertsSchema } from './schema'
import { addExpert, listPayments, markRefunded, retrySplit, updateExpert } from './admin'
import { acceptRules, actOnBooking, addSlots, createBatch, updateBatch } from './expert'
import { bookSession, cancelBooking, kindOfSlot, listBookings, listExperts, listTuitions, payTuition, stopTuition, studentSchedule } from './family'
import { schoolSessionCounts } from './school'
import { confirmPayment, type Gateway } from './payments'
import { approvalBlockers, monthKey, refundOnCancel, split, canPayAhead, expertTitle, isMeetingLink } from './rules'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }
let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
const urls = { appUrl: 'http://localhost:3000' }
const HOUR = 3_600_000

/** A fake Cashfree: links are paid by calling pay(linkId). */
function fakeGateway() {
  const links = new Map<string, { amount: number; status: string; paid: number }>()
  const splits: { orderId: string; vendorId: string; pct: number }[] = []
  let failSplit = false
  const gw: Gateway = {
    createLink: async l => { links.set(l.linkId, { amount: l.amountPaise / 100, status: 'ACTIVE', paid: 0 }); return { link_id: l.linkId, link_url: `https://pay.test/${l.linkId}`, link_status: 'ACTIVE', link_amount: l.amountPaise / 100, link_amount_paid: 0 } },
    getLink: async id => { const l = links.get(id)!; return { link_id: id, link_url: '', link_status: l.status, link_amount: l.amount, link_amount_paid: l.paid } },
    getPaidLinkOrders: async id => links.get(id)?.status === 'PAID' ? [{ order_id: `order-${id}`, order_amount: links.get(id)!.amount, order_status: 'PAID' }] : [],
    cancelLink: async id => { const l = links.get(id); if (l) l.status = 'CANCELLED' },
    splitOrder: async (orderId, vendorId, pct) => { if (failSplit) throw new Error('Easy Split is not enabled'); splits.push({ orderId, vendorId, pct }) },
  }
  return { gw, splits, links, pay: (id: string) => { const l = links.get(id)!; l.status = 'PAID'; l.paid = l.amount }, setFail: (v: boolean) => { failSplit = v } }
}
const linkOf = async (paymentId: number) => (await pool.query<{ link_id: string }>(`SELECT link_id FROM expert_payments WHERE id = $1`, [paymentId])).rows[0].link_id

async function family(grade = '9', phone: string | null = '9876543210') {
  const schoolId = await insert(`INSERT INTO schools (name) VALUES ('Test school')`)
  const studentId = await insert(`INSERT INTO students (school_id, name, grade) VALUES ($1, 'Asha Rao', $2)`, [schoolId, grade])
  const parentId = await insert(`INSERT INTO parents (school_id, name, phone) VALUES ($1, 'Parent', $2)`, [schoolId, phone])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [studentId, parentId])
  return { parentId, studentId, schoolId }
}

let seq = 0
async function expert(kind: 'psychologist' | 'tutor' | 'career_counsellor', o: { rci?: boolean; teachesAt?: number } = {}) {
  const { id } = await addExpert(pool, { kind, name: `${kind} ${++seq}`, email: `x${seq}-${Date.now()}@test.in`, phone: null, qualification: 'MSc Psychology', subjects: ['maths'], rciNumber: o.rci ? 'A12345' : null })
  await updateExpert(pool, id, 1, { policeVerified: true, vendorId: `vendor${id}`, sessionFeePaise: 80000, rciVerified: !!o.rci, teachesAtSchoolId: o.teachesAt ?? null,
    idChecked: true, qualificationChecked: true, experienceYears: 6, experienceChecked: true })
  await updateExpert(pool, id, 1, { status: 'approved' })
  await acceptRules(pool, id)
  return id
}

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 6 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255), grade VARCHAR(20));
    CREATE TABLE IF NOT EXISTS parents (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255), phone VARCHAR(20), email VARCHAR(255));
    CREATE TABLE IF NOT EXISTS student_parents (student_id INTEGER REFERENCES students(id) ON DELETE CASCADE, parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, school_id INTEGER, recipient_parent_id INTEGER, type VARCHAR(50), title VARCHAR(200), message TEXT, data JSONB);
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureExpertsSchema(pool)
  await ensureExpertsSchema(pool)
})
after(async () => { await pool?.end() })

test('rules: titles, split, refunds, links, paying ahead', () => {
  assert.equal(expertTitle('psychologist', true), 'Clinical psychologist (RCI registered)')
  assert.equal(expertTitle('psychologist', false), 'Counselling psychologist')
  assert.deepEqual(split(80000, 20), { commissionPaise: 16000, expertPaise: 64000, expertPct: 80 })
  const start = new Date('2027-01-10T10:00:00Z')
  assert.equal(refundOnCancel('parent', start, new Date(start.getTime() - 25 * HOUR)), 'full')
  assert.equal(refundOnCancel('parent', start, new Date(start.getTime() - 5 * HOUR)), 'none')
  assert.equal(refundOnCancel('expert', start, new Date(start.getTime() - 1 * HOUR)), 'full')
  assert.equal(isMeetingLink('https://meet.google.com/abc-defg-hij'), true)
  assert.equal(isMeetingLink('javascript:alert(1)'), false)
  assert.equal(canPayAhead('2027-01', new Date('2027-01-10T10:00:00+05:30')), false)
  assert.equal(canPayAhead('2027-01', new Date('2027-01-26T10:00:00+05:30')), true)
})

test('features are seeded off', opts, async () => {
  const { rows } = await pool.query(`SELECT DISTINCT enabled FROM plan_features WHERE feature_key IN ('expert-sessions', 'tuitions')`)
  assert.deepEqual(rows, [{ enabled: false }])
})

test('approval needs police verification; RCI checked needs a number', opts, async () => {
  const { id } = await addExpert(pool, { kind: 'psychologist', name: 'New', email: `n${Date.now()}@test.in`, phone: null, qualification: 'MA', subjects: [], rciNumber: null })
  await assert.rejects(updateExpert(pool, id, 1, { status: 'approved' }), /police/)
  await assert.rejects(updateExpert(pool, id, 1, { rciVerified: true }), /RCI/)
  await assert.rejects(addExpert(pool, { kind: 'tutor', name: 'Dupe', email: (await pool.query(`SELECT email FROM experts WHERE id = $1`, [id])).rows[0].email.toUpperCase(), phone: null, qualification: null, subjects: [], rciNumber: null }), /already listed/)
})

test('book, pay, confirm, split to the expert; the slot is gone for others', opts, async () => {
  const { gw, splits, pay } = fakeGateway()
  const f = await family()
  const ex = await expert('psychologist', { rci: true })
  const t = new Date(Date.now() + 3 * 24 * HOUR)
  t.setUTCSeconds(0, 0)
  await addSlots(pool, ex, 'psychologist', [t], 45)
  const list = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!
  assert.equal(list.title, 'Clinical psychologist (RCI registered)')
  assert.equal(list.slots.length, 1)
  const booked = await bookSession(pool, gw, f, list.slots[0].id, 'Exam stress', urls)
  assert.match(booked.payUrl, /^https:\/\/pay\.test\/wlyl-exp-\d+-[a-f0-9]{8}$/)
  // Held: the slot no longer shows, and a second family can't take it.
  assert.equal((await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots.length, 0)
  await assert.rejects(bookSession(pool, gw, await family(), list.slots[0].id, null, urls), /no longer available|just booked/)
  const link = await linkOf(booked.paymentId)
  assert.deepEqual(await confirmPayment(pool, gw, link), { state: 'not_paid' })
  pay(link)
  assert.deepEqual(await confirmPayment(pool, gw, link), { state: 'paid' })
  assert.deepEqual(await confirmPayment(pool, gw, link), { state: 'already_paid' })
  assert.deepEqual(splits, [{ orderId: `order-${link}`, vendorId: `vendor${ex}`, pct: 80 }])
  const [b] = await listBookings(pool, f)
  assert.equal(b.status, 'confirmed')
  assert.equal(b.joinLink, null) // too early to show
  const { rows: n } = await pool.query(`SELECT type FROM notifications WHERE recipient_parent_id = $1`, [f.parentId])
  assert.deepEqual(n.map(r => r.type), ['expert_booking_confirmed'])
  // The expert adds a link; it shows to the child 15 minutes before.
  await actOnBooking(pool, ex, b.id, { action: 'link', meetingLink: 'https://meet.google.com/abc-defg-hij' })
  const soon = new Date(t.getTime() - 10 * 60_000)
  assert.equal((await studentSchedule(pool, f, soon)).sessions[0].joinLink, 'https://meet.google.com/abc-defg-hij')
  assert.equal((await studentSchedule(pool, f, new Date(t.getTime() - 60 * 60_000))).sessions[0].joinLink, null)
})

test('a parent needs a phone number to pay, and nothing is left held', opts, async () => {
  const { gw } = fakeGateway()
  const f = await family('9', null)
  const ex = await expert('psychologist')
  const t = new Date(Date.now() + 4 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t], 30)
  const slot = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots[0]
  await assert.rejects(bookSession(pool, gw, f, slot.id, null, urls), /mobile number/)
  assert.equal((await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots.length, 1)
})

test('cancelling: unpaid frees the slot; paid 24h+ ahead is refunded; late is not; expert cancel always refunds', opts, async () => {
  const fk = fakeGateway()
  const f = await family()
  const ex = await expert('psychologist')
  const t1 = new Date(Date.now() + 5 * 24 * HOUR), t2 = new Date(Date.now() + 6 * 24 * HOUR), t3 = new Date(Date.now() + 7 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t1, t2, t3], 45)
  const slots = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots
  // Unpaid
  const a = await bookSession(pool, fk.gw, f, slots[0].id, null, urls)
  assert.deepEqual(await cancelBooking(pool, fk.gw, f, a.bookingId), { refund: 'none' })
  assert.equal(fk.links.get(await linkOf(a.paymentId))!.status, 'CANCELLED')
  // Paid, cancelled early
  const b = await bookSession(pool, fk.gw, f, slots[1].id, null, urls)
  fk.pay(await linkOf(b.paymentId)); await confirmPayment(pool, fk.gw, await linkOf(b.paymentId))
  assert.deepEqual(await cancelBooking(pool, fk.gw, f, b.bookingId), { refund: 'full' })
  // Paid, cancelled within 24 hours
  const c = await bookSession(pool, fk.gw, f, slots[2].id, null, urls)
  fk.pay(await linkOf(c.paymentId)); await confirmPayment(pool, fk.gw, await linkOf(c.paymentId))
  assert.deepEqual(await cancelBooking(pool, fk.gw, f, c.bookingId, new Date(t3.getTime() - 3 * HOUR)), { refund: 'none' })
  // Another parent can't cancel
  await assert.rejects(cancelBooking(pool, fk.gw, { parentId: f.parentId + 999 }, b.bookingId), /Not found/)
  // The refund shows to WLYL, and is marked done
  const due = (await listPayments(pool)).find(p => p.id === b.paymentId)!
  assert.equal(due.refund, 'due')
  await markRefunded(pool, b.paymentId, 'Refunded in Cashfree')
  assert.equal((await listBookings(pool, f)).find(x => x.id === b.bookingId)!.status, 'refunded')
  // The expert cancels a paid booking: full refund and a note to the parent
  const t4 = new Date(Date.now() + 8 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t4], 45)
  const s4 = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots.find((s: { startsAt: string }) => s.startsAt === t4.toISOString())!
  const d = await bookSession(pool, fk.gw, f, s4.id, null, urls)
  fk.pay(await linkOf(d.paymentId)); await confirmPayment(pool, fk.gw, await linkOf(d.paymentId))
  await actOnBooking(pool, ex, d.bookingId, { action: 'cancel', reason: 'Unwell' })
  assert.equal((await listBookings(pool, f)).find(x => x.id === d.bookingId)!.status, 'refund_due')
})

test('a payment after the hold ended and the slot went to someone else becomes a refund', opts, async () => {
  const fk = fakeGateway()
  const f1 = await family(), f2 = await family()
  const ex = await expert('psychologist')
  const t = new Date(Date.now() + 9 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t], 45)
  const slot = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots[0]
  const a = await bookSession(pool, fk.gw, f1, slot.id, null, urls)
  await pool.query(`UPDATE expert_bookings SET hold_until = NOW() - interval '1 minute' WHERE id = $1`, [a.bookingId])
  const b = await bookSession(pool, fk.gw, f2, slot.id, null, urls)
  fk.pay(await linkOf(b.paymentId)); await confirmPayment(pool, fk.gw, await linkOf(b.paymentId))
  fk.pay(await linkOf(a.paymentId))
  assert.deepEqual(await confirmPayment(pool, fk.gw, await linkOf(a.paymentId)), { state: 'refund_due' })
  assert.equal(fk.splits.length, 1)
})

test('a failed payout is kept for retry; the booking stands', opts, async () => {
  const fk = fakeGateway()
  fk.setFail(true)
  const f = await family()
  const ex = await expert('psychologist')
  const t = new Date(Date.now() + 10 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t], 45)
  const slot = (await listExperts(pool, 'psychologist', 0)).find((p: { id: number }) => p.id === ex)!.slots[0]
  const a = await bookSession(pool, fk.gw, f, slot.id, null, urls)
  fk.pay(await linkOf(a.paymentId))
  assert.deepEqual(await confirmPayment(pool, fk.gw, await linkOf(a.paymentId)), { state: 'paid' })
  assert.equal((await listPayments(pool)).find(p => p.id === a.paymentId)!.split, 'failed')
  fk.setFail(false)
  assert.equal(await retrySplit(pool, fk.gw, a.paymentId), 'done')
})

test('slots must not overlap; a tutor\'s doubt session is one hour', opts, async () => {
  const ex = await expert('psychologist')
  const t = new Date(Date.now() + 11 * 24 * HOUR)
  await addSlots(pool, ex, 'psychologist', [t], 60)
  await assert.rejects(addSlots(pool, ex, 'psychologist', [new Date(t.getTime() + 30 * 60_000)], 30), /overlap/)
  await assert.rejects(addSlots(pool, ex, 'tutor', [new Date(t.getTime() + 5 * HOUR)], 30), /doubt session is 60/)
})

test('#671: approval needs ID, degree, experience and police checks; a changed qualification must be checked again', opts, async () => {
  assert.equal(approvalBlockers({ kind: 'tutor', policeVerified: true, qualification: 'BSc', idChecked: true, qualificationChecked: true, experienceChecked: true, experienceYears: 3 }).length, 0)
  assert.equal(approvalBlockers({ kind: 'tutor', policeVerified: false, qualification: null, idChecked: false, qualificationChecked: false, experienceChecked: false, experienceYears: null }).length, 4)
  const { id } = await addExpert(pool, { kind: 'tutor', name: 'Checks', email: `c${Date.now()}@test.in`, phone: null, qualification: 'BSc Maths', subjects: ['Maths'], rciNumber: null })
  await updateExpert(pool, id, 1, { policeVerified: true, qualificationChecked: true, experienceYears: 4, experienceChecked: true })
  await assert.rejects(updateExpert(pool, id, 1, { status: 'approved' }), /photo ID/)
  await updateExpert(pool, id, 1, { idChecked: true, qualification: 'MSc Maths' })
  await assert.rejects(updateExpert(pool, id, 1, { status: 'approved' }), /degree certificate/)
  await updateExpert(pool, id, 1, { qualificationChecked: true, status: 'approved' })
  // No column can hold an ID number.
  const { rows } = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'experts' AND column_name ~ '(aadhaar|pan|passport|licence|id_number)'`)
  assert.deepEqual(rows, [])
})

test('#671: doubt sessions and career counsellors book like psychologist sessions; the school sees counts only', opts, async () => {
  const fk = fakeGateway()
  const f = await family('9')
  const tutor = await expert('tutor')
  const ownTeacher = await expert('tutor', { teachesAt: f.schoolId })
  const counsellor = await expert('career_counsellor')
  const psych = await expert('psychologist')
  const t = new Date(Date.now() + 4 * 24 * HOUR); t.setUTCSeconds(0, 0)
  await addSlots(pool, tutor, 'tutor', [t], 60)
  await addSlots(pool, ownTeacher, 'tutor', [t], 60)
  await addSlots(pool, counsellor, 'career_counsellor', [t], 45)
  await addSlots(pool, psych, 'psychologist', [new Date(t.getTime() + 2 * HOUR)], 45)
  const tutors = await listExperts(pool, 'tutor', f.schoolId)
  assert.ok(tutors.some(x => x.id === tutor))
  assert.ok(!tutors.some(x => x.id === ownTeacher), 'a tutor who teaches at the child\'s school is hidden')
  const slot = tutors.find(x => x.id === tutor)!.slots[0]
  assert.equal(slot.minutes, 60)
  assert.equal(await kindOfSlot(pool, slot.id), 'tutor')
  const own = (await pool.query(`SELECT id FROM expert_slots WHERE expert_id = $1`, [ownTeacher])).rows[0].id
  await assert.rejects(bookSession(pool, fk.gw, f, own, null, urls), /teaches at your child/)
  const a = await bookSession(pool, fk.gw, f, slot.id, 'Algebra doubts', urls)
  const c = (await listExperts(pool, 'career_counsellor', f.schoolId)).find(x => x.id === counsellor)!
  assert.equal(c.title, 'Career counsellor')
  const b = await bookSession(pool, fk.gw, f, c.slots[0].id, null, urls)
  const p = (await listExperts(pool, 'psychologist', f.schoolId)).find(x => x.id === psych)!
  const d = await bookSession(pool, fk.gw, f, p.slots[0].id, null, urls)
  for (const x of [a, b, d]) { const l = await linkOf(x.paymentId); fk.pay(l); await confirmPayment(pool, fk.gw, l) }
  assert.deepEqual((await listBookings(pool, f, new Date(), 'tutor')).map(x => x.kind), ['tutor'])
  assert.equal((await listBookings(pool, f)).length, 3)
  // The school sees only psychologist sessions, as counts: one booked ahead, none held yet; then one held.
  assert.deepEqual({ ...(await schoolSessionCounts(pool, f.schoolId)), months: undefined }, { upcoming: 1, total: 0, months: undefined })
  const later = new Date(t.getTime() + 3 * HOUR)
  const counts = await schoolSessionCounts(pool, f.schoolId, later)
  assert.equal(counts.total, 1)
  assert.equal(counts.months.length, 6)
  assert.deepEqual(Object.keys(counts.months[0]).sort(), ['held', 'month'])
})

test('#671: a one-to-one daily plan is for one student, 30, 45 or 60 minutes', opts, async () => {
  const tutor = await expert('tutor')
  const base = { subject: 'Maths', grades: ['9'], days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], startTime: '18:00', monthlyFeePaise: 300000, joinLink: null, description: null, title: 'Daily maths' }
  await assert.rejects(createBatch(pool, tutor, 'tutor', { ...base, minutes: 90, seats: 1, planType: 'personal' }), /30, 45 or 60/)
  await assert.rejects(createBatch(pool, tutor, 'tutor', { ...base, minutes: 45, seats: 3, planType: 'personal' }), /one student/)
  const id = await createBatch(pool, tutor, 'tutor', { ...base, minutes: 45, seats: 1, planType: 'personal' })
  const f = await family('9')
  const got = (await listTuitions(pool, f)).batches.find(b => b.id === id)!
  assert.equal(got.planType, 'personal')
  assert.equal(got.seatsLeft, 1)
  await assert.rejects(updateBatch(pool, tutor, id, { seats: 2 }), /one student/)
})

test('tuitions: grade filter, own-school tutor hidden, seats, monthly payment, stop and close', opts, async () => {
  const fk = fakeGateway()
  const f = await family('9')
  const tutor = await expert('tutor')
  const ownTeacher = await expert('tutor', { teachesAt: f.schoolId })
  const base = { subject: 'Maths', days: ['mon', 'wed'], startTime: '17:00', minutes: 60, monthlyFeePaise: 150000, joinLink: 'https://meet.google.com/xyz-abcd-efg', description: null, planType: 'group' as const }
  const batch = await createBatch(pool, tutor, 'tutor', { ...base, title: 'Class 9 maths', grades: ['9'], seats: 1 })
  const class6 = await createBatch(pool, tutor, 'tutor', { ...base, title: 'Class 6 maths', grades: ['6'], seats: 10 })
  const ownBatch = await createBatch(pool, ownTeacher, 'tutor', { ...base, title: 'Own school', grades: ['9'], seats: 10 })
  const ours = new Set([batch, class6, ownBatch]) // the test database may hold batches from earlier runs
  await assert.rejects(createBatch(pool, tutor, 'tutor', { ...base, title: 'Too big', grades: ['9'], seats: 40 }), /1 to 25/)
  const list = await listTuitions(pool, f)
  assert.deepEqual(list.batches.filter(b => ours.has(b.id)).map(b => b.title), ['Class 9 maths'])
  const p = await payTuition(pool, fk.gw, f, batch, urls)
  assert.equal(p.month, monthKey())
  // The only seat is held, so another child can't take it
  await assert.rejects(payTuition(pool, fk.gw, await family('9'), batch, urls), /full/)
  fk.pay(await linkOf(p.paymentId)); await confirmPayment(pool, fk.gw, await linkOf(p.paymentId))
  const mine = (await listTuitions(pool, f)).batches.find(b => b.id === batch)!
  assert.equal(mine.enrolment?.status, 'active')
  assert.equal(mine.enrolment?.active, true)
  assert.equal((await studentSchedule(pool, f)).classes[0].joinLink, 'https://meet.google.com/xyz-abcd-efg')
  const mid = new Date(); mid.setUTCDate(10)
  await assert.rejects(payTuition(pool, fk.gw, f, batch, urls, mid), /already paid|25th/)
  // Paying ahead from the 25th
  const late = new Date(); late.setUTCDate(26)
  if (monthKey(late) === monthKey()) {
    const next = await payTuition(pool, fk.gw, f, batch, urls, late)
    assert.notEqual(next.month, monthKey())
    await pool.query(`UPDATE expert_payments SET status = 'expired' WHERE id = $1`, [next.paymentId])
  }
  // The tutor closes the class: the family gets a refund for this month
  await updateBatch(pool, tutor, batch, { close: true })
  const { rows: [en] } = await pool.query(`SELECT status FROM tuition_enrolments WHERE id = $1`, [p.enrolmentId])
  assert.equal(en.status, 'refund_due')
  assert.equal((await listPayments(pool)).find(x => x.id === p.paymentId)!.refund, 'due')
  // Stopping an unpaid enrolment cancels it
  const batch2 = await createBatch(pool, tutor, 'tutor', { ...base, title: 'Class 9 science', grades: ['9'], seats: 5 })
  const q = await payTuition(pool, fk.gw, f, batch2, urls)
  assert.deepEqual(await stopTuition(pool, f, q.enrolmentId), { status: 'cancelled' })
  // A tutor who teaches at the child's school is refused even by id
  const own = (await pool.query(`SELECT id FROM tuition_batches WHERE expert_id = $1`, [ownTeacher])).rows[0].id
  await assert.rejects(payTuition(pool, fk.gw, f, own, urls), /teaches at your child/)
})
