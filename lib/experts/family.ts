// Experts (#666, #671), parent and student side: finding a psychologist, a tutor's one-hour doubt session, a career
// counsellor or a tuition class (group or one-to-one), booking, paying, cancelling.
import type { Pool } from 'pg'
import {
  KIND_TAB, SLOTS_AHEAD_DAYS, canBookSlot, canPayAhead, expertTitle, gradeOf, linkVisible, monthKey, monthLabel, payableMonth,
  refundOnCancel, type BookingStatus, type EnrolmentStatus, type ExpertKind,
} from './rules'
import { createPayment, holdUntil, releaseExpiredHolds, type Gateway } from './payments'

type Db = Pick<Pool, 'query'>
type Tx = Pick<Pool, 'connect' | 'query'>
export type Family = { parentId: number; studentId: number; schoolId: number }
export type Urls = { appUrl: string }

export class FamilyError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

// Experts a family may book: approved, checked, with a payout account and the rules accepted.
const BOOKABLE = `e.status = 'approved' AND e.police_verified AND e.rules_accepted_at IS NOT NULL AND e.cashfree_vendor_id IS NOT NULL`

/** Experts of one kind that a family can book a one-to-one session with, each with free times for the next 30 days.
 * A tutor who teaches at the family's school is left out (RTE Act s28). */
export async function listExperts(db: Db, kind: ExpertKind, schoolId: number, now: Date = new Date()) {
  await releaseExpiredHolds(db)
  const { rows } = await db.query<{
    id: number; name: string; rci_verified: boolean; qualification: string | null; languages: string[]; bio: string | null
    session_fee_paise: number; session_minutes: number; subjects: string[]; experience_years: number | null
  }>(
    `SELECT e.id, e.name, e.rci_verified, e.qualification, e.languages, e.bio, e.session_fee_paise, e.session_minutes, e.subjects, e.experience_years
     FROM experts e WHERE e.kind = $1 AND ${BOOKABLE} AND e.session_fee_paise IS NOT NULL
       AND (e.teaches_at_school_id IS NULL OR e.teaches_at_school_id <> $2)
     ORDER BY e.rci_verified DESC, e.name`, [kind, schoolId])
  const { rows: slots } = await db.query<{ id: number; expert_id: number; starts_at: Date; minutes: number }>(
    `SELECT s.id, s.expert_id, s.starts_at, s.minutes FROM expert_slots s
     WHERE s.removed_at IS NULL AND s.starts_at > $1::timestamptz AND s.starts_at < $1::timestamptz + make_interval(days => $2)
       AND s.expert_id = ANY($3)
       AND NOT EXISTS (SELECT 1 FROM expert_bookings b WHERE b.slot_id = s.id AND b.status IN ('pending_payment', 'confirmed', 'completed'))
     ORDER BY s.starts_at`, [now.toISOString(), SLOTS_AHEAD_DAYS, rows.map(r => r.id)])
  return rows.map(r => ({
    id: r.id, name: r.name, title: expertTitle(kind, r.rci_verified), qualification: r.qualification, languages: r.languages,
    bio: r.bio, feePaise: r.session_fee_paise, minutes: r.session_minutes, subjects: r.subjects, experienceYears: r.experience_years,
    // Every free time in the next 30 days, so the parent can pick a date and then a time.
    slots: slots.filter(s => s.expert_id === r.id && canBookSlot(s.starts_at, now))
      .map(s => ({ id: s.id, startsAt: s.starts_at.toISOString(), minutes: s.minutes })),
  }))
}

/** Which kind of expert a slot belongs to, so the route can check the school has that feature on. */
export async function kindOfSlot(db: Db, slotId: number): Promise<ExpertKind | null> {
  const { rows: [r] } = await db.query<{ kind: ExpertKind }>(
    `SELECT e.kind FROM expert_slots s JOIN experts e ON e.id = s.expert_id WHERE s.id = $1`, [slotId])
  return r?.kind ?? null
}

async function childOf(db: Db, f: Family) {
  const { rows: [child] } = await db.query<{ name: string; grade: string | null }>(
    `SELECT s.name, s.grade FROM students s JOIN student_parents sp ON sp.student_id = s.id
     WHERE s.id = $1 AND s.school_id = $2 AND sp.parent_id = $3`, [f.studentId, f.schoolId, f.parentId])
  if (!child) throw new FamilyError('Not found', 404)
  return child
}

/** Holds a slot for 20 minutes and makes the payment link. */
export async function bookSession(pool: Tx, gw: Gateway, f: Family, slotId: number, note: string | null, urls: Urls, now: Date = new Date()) {
  await releaseExpiredHolds(pool)
  const child = await childOf(pool, f)
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [slot] } = await c.query<{
      id: number; starts_at: Date; minutes: number; expert_id: number; name: string; fee: number | null; pct: string; kind: ExpertKind; teaches_at: number | null
    }>(
      `SELECT s.id, s.starts_at, s.minutes, s.expert_id, e.name, e.session_fee_paise AS fee, e.commission_pct AS pct, e.kind,
         e.teaches_at_school_id AS teaches_at
       FROM expert_slots s JOIN experts e ON e.id = s.expert_id
       WHERE s.id = $1 AND s.removed_at IS NULL AND ${BOOKABLE} FOR UPDATE OF s`, [slotId])
    if (!slot || !slot.fee) throw new FamilyError('This time is no longer available.', 409)
    if (slot.teaches_at === f.schoolId) throw new FamilyError('This tutor teaches at your child’s school, so they can’t take your child for paid tuition.', 409)
    if (!canBookSlot(slot.starts_at, now)) throw new FamilyError('This time is too soon to book. Pick a later one.', 409)
    const { rows: [taken] } = await c.query(
      `SELECT 1 FROM expert_bookings WHERE slot_id = $1 AND status IN ('pending_payment', 'confirmed', 'completed')`, [slotId])
    if (taken) throw new FamilyError('Someone has just booked this time. Pick another.', 409)
    const hold = holdUntil(now)
    const { rows: [b] } = await c.query<{ id: number }>(
      `INSERT INTO expert_bookings (slot_id, expert_id, parent_id, student_id, school_id, status, amount_paise, note_for_expert, consent_at, hold_until)
       VALUES ($1, $2, $3, $4, $5, 'pending_payment', $6, $7, NOW(), $8) RETURNING id`,
      [slotId, slot.expert_id, f.parentId, f.studentId, f.schoolId, slot.fee, note?.trim() || null, hold])
    const when = slot.starts_at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    const pay = await createPayment(c, gw, {
      purpose: 'session', bookingId: b.id, expertId: slot.expert_id, parentId: f.parentId, amountPaise: slot.fee,
      commissionPct: Number(slot.pct), description: `Session with ${slot.name} for ${child.name}, ${when}`, expiresAt: hold,
    }, { appUrl: urls.appUrl, returnPath: `/parent?tab=${KIND_TAB[slot.kind]}` })
    await c.query('COMMIT')
    return { bookingId: b.id, paymentId: pay.paymentId, payUrl: pay.payUrl, holdUntil: hold.toISOString() }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

export async function listBookings(db: Db, f: Family, now: Date = new Date(), kind: ExpertKind | null = null) {
  await releaseExpiredHolds(db)
  const { rows } = await db.query<{
    id: number; status: BookingStatus; amount_paise: number; starts_at: Date; minutes: number; name: string; rci_verified: boolean; kind: ExpertKind
    meeting_link: string | null; pay_url: string | null; payment_id: number | null; payment_status: string | null; link_id: string | null; refund_status: string | null
  }>(
    `SELECT b.id, b.status, b.amount_paise, s.starts_at, s.minutes, e.name, e.rci_verified, e.kind, b.meeting_link,
       p.link_url AS pay_url, p.id AS payment_id, p.status AS payment_status, p.link_id, p.refund_status
     FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id
     LEFT JOIN LATERAL (SELECT * FROM expert_payments WHERE booking_id = b.id ORDER BY id DESC LIMIT 1) p ON TRUE
     WHERE b.parent_id = $1 AND b.student_id = $2 AND b.school_id = $3 AND ($4::text IS NULL OR e.kind = $4)
     ORDER BY s.starts_at DESC LIMIT 50`,
    [f.parentId, f.studentId, f.schoolId, kind])
  return rows.map(r => ({
    id: r.id, status: r.status, amountPaise: r.amount_paise, startsAt: r.starts_at.toISOString(), minutes: r.minutes,
    expert: r.name, title: expertTitle(r.kind, r.rci_verified), kind: r.kind,
    joinLink: r.status === 'confirmed' && linkVisible(r.starts_at, r.minutes, now) ? r.meeting_link : null,
    payUrl: r.status === 'pending_payment' ? r.pay_url : null, paymentId: r.payment_id, refundStatus: r.refund_status,
    canCancel: r.status === 'pending_payment' || (r.status === 'confirmed' && r.starts_at > now),
    refundIfCancelled: r.status === 'confirmed' ? refundOnCancel('parent', r.starts_at, now) === 'full' : null,
  }))
}

/** The parent cancels. Unpaid: the hold ends. Paid: a full refund 24 hours or more ahead, none after. */
export async function cancelBooking(pool: Tx, gw: Gateway | null, f: Pick<Family, 'parentId'>, bookingId: number, now: Date = new Date()) {
  const c = await pool.connect()
  let cancelLinkId: string | null = null
  try {
    await c.query('BEGIN')
    const { rows: [b] } = await c.query<{ status: BookingStatus; starts_at: Date }>(
      `SELECT b.status, s.starts_at FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id
       WHERE b.id = $1 AND b.parent_id = $2 FOR UPDATE OF b`, [bookingId, f.parentId])
    if (!b) throw new FamilyError('Not found', 404)
    let refund: 'full' | 'none' = 'none'
    if (b.status === 'pending_payment') {
      await c.query(`UPDATE expert_bookings SET status = 'cancelled', cancelled_by = 'parent', hold_until = NULL, updated_at = NOW() WHERE id = $1`, [bookingId])
      const { rows: [p] } = await c.query<{ link_id: string }>(`SELECT link_id FROM expert_payments WHERE booking_id = $1 AND status = 'created' ORDER BY id DESC LIMIT 1`, [bookingId])
      cancelLinkId = p?.link_id ?? null
    } else if (b.status === 'confirmed' && b.starts_at > now) {
      refund = refundOnCancel('parent', b.starts_at, now)
      await c.query(`UPDATE expert_bookings SET status = $2, cancelled_by = 'parent', updated_at = NOW() WHERE id = $1`,
        [bookingId, refund === 'full' ? 'refund_due' : 'cancelled'])
      if (refund === 'full') await c.query(
        `UPDATE expert_payments SET refund_status = 'due', refund_note = 'Parent cancelled 24 hours or more ahead', updated_at = NOW()
         WHERE booking_id = $1 AND status = 'paid'`, [bookingId])
    } else {
      throw new FamilyError('This session can no longer be cancelled.', 409)
    }
    await c.query('COMMIT')
    if (cancelLinkId && gw) await gw.cancelLink(cancelLinkId).catch(err => console.error('[experts] cancel link', err))
    return { refund }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// ── Tuitions ──────────────────────────────────────────────────────────────────

export async function listTuitions(db: Db, f: Family, now: Date = new Date()) {
  await releaseExpiredHolds(db)
  const child = await childOf(db, f)
  const grade = gradeOf(child.grade)
  const { rows } = await db.query<{
    id: number; title: string; subject: string; grades: string[]; days: string[]; start_time: string; minutes: number
    monthly_fee_paise: number; seats: number; description: string | null; tutor: string; qualification: string | null; taken: number
    plan_type: 'group' | 'personal'; experience_years: number | null
  }>(
    `SELECT tb.id, tb.title, tb.subject, tb.grades, tb.days, to_char(tb.start_time, 'HH24:MI') AS start_time, tb.minutes,
       tb.monthly_fee_paise, tb.seats, tb.description, tb.plan_type, e.name AS tutor, e.qualification, e.experience_years,
       (SELECT COUNT(*)::int FROM tuition_enrolments en WHERE en.batch_id = tb.id AND en.status IN ('pending_payment', 'active')) AS taken
     FROM tuition_batches tb JOIN experts e ON e.id = tb.expert_id
     WHERE tb.status = 'open' AND e.kind = 'tutor' AND ${BOOKABLE} AND $1 = ANY(tb.grades)
       AND (e.teaches_at_school_id IS NULL OR e.teaches_at_school_id <> $2)
     ORDER BY tb.subject, tb.title`, [grade, f.schoolId])
  const { rows: mine } = await db.query<{ id: number; batch_id: number; status: EnrolmentStatus; paid_through: string | null; pay_id: number | null; pay_url: string | null }>(
    `SELECT en.id, en.batch_id, en.status, en.paid_through, p.id AS pay_id, p.link_url AS pay_url
     FROM tuition_enrolments en
     LEFT JOIN LATERAL (SELECT id, link_url FROM expert_payments WHERE enrolment_id = en.id AND status = 'created' ORDER BY id DESC LIMIT 1) p ON TRUE
     WHERE en.student_id = $1 AND en.parent_id = $2 AND en.status IN ('pending_payment', 'active', 'stopped', 'refund_due')
     ORDER BY en.id DESC`, [f.studentId, f.parentId])
  const current = monthKey(now)
  return {
    grade,
    batches: rows.map(r => {
      const en = mine.find(m => m.batch_id === r.id)
      return {
        id: r.id, title: r.title, subject: r.subject, grades: r.grades, days: r.days, startTime: r.start_time, minutes: r.minutes,
        monthlyFeePaise: r.monthly_fee_paise, seatsLeft: Math.max(0, r.seats - r.taken), description: r.description,
        tutor: r.tutor, qualification: r.qualification, planType: r.plan_type, experienceYears: r.experience_years,
        enrolment: en ? {
          id: en.id, status: en.status, paidThrough: en.paid_through, paidThroughLabel: en.paid_through ? monthLabel(en.paid_through) : null,
          active: en.status !== 'refund_due' && !!en.paid_through && en.paid_through >= current,
          canPay: (en.status === 'active') && canPayAhead(en.paid_through, now) && !en.pay_id, nextMonth: payableMonth(en.paid_through, now),
          pendingPaymentId: en.pay_id, payUrl: en.pay_url,
        } : null,
      }
    }),
  }
}

/** Enrols a child and makes the first month's payment link, or a payment link for the next month of an enrolment. */
export async function payTuition(pool: Tx, gw: Gateway, f: Family, batchId: number, urls: Urls, now: Date = new Date()) {
  await releaseExpiredHolds(pool)
  const child = await childOf(pool, f)
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [tb] } = await c.query<{ id: number; title: string; grades: string[]; seats: number; fee: number; expert_id: number; pct: string; teaches_at: number | null; status: string }>(
      `SELECT tb.id, tb.title, tb.grades, tb.seats, tb.monthly_fee_paise AS fee, tb.expert_id, tb.status, e.commission_pct AS pct, e.teaches_at_school_id AS teaches_at
       FROM tuition_batches tb JOIN experts e ON e.id = tb.expert_id WHERE tb.id = $1 AND e.kind = 'tutor' AND ${BOOKABLE} FOR UPDATE OF tb`, [batchId])
    if (!tb || tb.status !== 'open') throw new FamilyError('This class is not taking students.', 409)
    if (tb.teaches_at === f.schoolId) throw new FamilyError('This tutor teaches at your child’s school, so they can’t take your child for paid tuition.', 409)
    if (!tb.grades.includes(gradeOf(child.grade))) throw new FamilyError('This class is for other classes.', 409)

    const { rows: [en] } = await c.query<{ id: number; status: EnrolmentStatus; paid_through: string | null }>(
      `SELECT id, status, paid_through FROM tuition_enrolments WHERE batch_id = $1 AND student_id = $2 AND status IN ('pending_payment', 'active') FOR UPDATE`,
      [batchId, f.studentId])
    let enrolmentId: number
    let month: string
    let expires: Date
    if (!en) {
      const { rows: [{ n }] } = await c.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM tuition_enrolments WHERE batch_id = $1 AND status IN ('pending_payment', 'active')`, [batchId])
      if (n >= tb.seats) throw new FamilyError('This class is full.', 409)
      expires = holdUntil(now)
      const { rows: [row] } = await c.query<{ id: number }>(
        `INSERT INTO tuition_enrolments (batch_id, parent_id, student_id, school_id, status, consent_at, hold_until)
         VALUES ($1, $2, $3, $4, 'pending_payment', NOW(), $5) RETURNING id`, [batchId, f.parentId, f.studentId, f.schoolId, expires])
      enrolmentId = row.id
      month = monthKey(now)
    } else if (en.status === 'active') {
      if (!canPayAhead(en.paid_through, now)) throw new FamilyError('This month is already paid. You can pay for next month from the 25th.', 409)
      enrolmentId = en.id
      month = payableMonth(en.paid_through, now)
      expires = new Date(now.getTime() + 2 * 86_400_000)
    } else {
      throw new FamilyError('A payment for this class is already waiting. Open it from the class card.', 409)
    }
    const pay = await createPayment(c, gw, {
      purpose: 'tuition', enrolmentId, month, expertId: tb.expert_id, parentId: f.parentId, amountPaise: tb.fee,
      commissionPct: Number(tb.pct), description: `${tb.title} for ${child.name}, ${monthLabel(month)}`, expiresAt: expires,
    }, { appUrl: urls.appUrl, returnPath: '/parent?tab=tuitions' })
    await c.query('COMMIT')
    return { enrolmentId, month, paymentId: pay.paymentId, payUrl: pay.payUrl }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

/** Stops a tuition at the end of the paid month. An unpaid enrolment is simply cancelled. */
export async function stopTuition(db: Db, f: Pick<Family, 'parentId'>, enrolmentId: number) {
  const { rows: [en] } = await db.query<{ status: EnrolmentStatus }>(
    `UPDATE tuition_enrolments SET status = CASE WHEN status = 'pending_payment' THEN 'cancelled' ELSE 'stopped' END, hold_until = NULL, updated_at = NOW()
     WHERE id = $1 AND parent_id = $2 AND status IN ('pending_payment', 'active') RETURNING status`, [enrolmentId, f.parentId])
  if (!en) throw new FamilyError('Not found', 404)
  return { status: en.status }
}

/** The parent's own payment, for the "I've paid" check. */
export async function parentPayment(db: Db, parentId: number, paymentId: number) {
  const { rows: [p] } = await db.query<{ link_id: string; status: string }>(
    `SELECT link_id, status FROM expert_payments WHERE id = $1 AND parent_id = $2`, [paymentId, parentId])
  return p ?? null
}

// ── Student ───────────────────────────────────────────────────────────────────

/** The child's upcoming sessions and paid classes. Join links show only when they're usable. */
export async function studentSchedule(db: Db, child: { studentId: number; schoolId: number }, now: Date = new Date()) {
  const { rows: sessions } = await db.query<{ id: number; starts_at: Date; minutes: number; name: string; rci_verified: boolean; kind: ExpertKind; meeting_link: string | null }>(
    `SELECT b.id, s.starts_at, s.minutes, e.name, e.rci_verified, e.kind, b.meeting_link
     FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id
     WHERE b.student_id = $1 AND b.school_id = $2 AND b.status = 'confirmed' AND s.starts_at + make_interval(mins => s.minutes) > $3::timestamptz
     ORDER BY s.starts_at LIMIT 10`, [child.studentId, child.schoolId, now.toISOString()])
  const { rows: classes } = await db.query<{ id: number; title: string; subject: string; days: string[]; start_time: string; minutes: number; join_link: string | null; tutor: string; paid_through: string }>(
    `SELECT tb.id, tb.title, tb.subject, tb.days, to_char(tb.start_time, 'HH24:MI') AS start_time, tb.minutes, tb.join_link, e.name AS tutor, en.paid_through
     FROM tuition_enrolments en JOIN tuition_batches tb ON tb.id = en.batch_id JOIN experts e ON e.id = tb.expert_id
     WHERE en.student_id = $1 AND en.school_id = $2 AND en.status IN ('active', 'stopped') AND en.paid_through >= $3 AND tb.status = 'open'
     ORDER BY tb.subject`, [child.studentId, child.schoolId, monthKey(now)])
  return {
    sessions: sessions.map(s => ({
      id: s.id, startsAt: s.starts_at.toISOString(), minutes: s.minutes, expert: s.name, title: expertTitle(s.kind, s.rci_verified),
      joinLink: linkVisible(s.starts_at, s.minutes, now) ? s.meeting_link : null,
    })),
    classes: classes.map(k => ({ id: k.id, title: k.title, subject: k.subject, days: k.days, startTime: k.start_time, minutes: k.minutes, tutor: k.tutor, joinLink: k.join_link, paidThroughLabel: monthLabel(k.paid_through) })),
  }
}
