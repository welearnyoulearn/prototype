// Experts (#666, #671), expert side: profile, accepting the rules, slots (psychologists, career counsellors, and tutors'
// one-hour doubt sessions), bookings and tuition classes (group batches and one-to-one daily plans).
import type { Pool } from 'pg'
import {
  DOUBT_SESSION_MINUTES, MAX_BATCH_SEATS, SESSION_MINUTES, SLOTS_AHEAD_DAYS, bookingBlockers, expertTitle, isMeetingLink, monthKey,
  type BookingStatus, type ExpertKind,
} from './rules'

type Db = Pick<Pool, 'query'>
type Tx = Pick<Pool, 'connect' | 'query'>
export class ExpertError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export async function profile(db: Db, expertId: number) {
  const { rows: [e] } = await db.query<{
    id: number; kind: ExpertKind; name: string; email: string; phone: string | null; bio: string | null; qualification: string | null
    languages: string[]; subjects: string[]; rci_number: string | null; rci_verified: boolean; police_verified: boolean
    rules_accepted_at: Date | null; session_fee_paise: number | null; session_minutes: number; default_meeting_link: string | null
    cashfree_vendor_id: string | null; commission_pct: string; status: 'pending' | 'approved' | 'suspended'; experience_years: number | null
  }>(`SELECT * FROM experts WHERE id = $1`, [expertId])
  if (!e) throw new ExpertError('Not found', 404)
  return {
    id: e.id, kind: e.kind, name: e.name, email: e.email, phone: e.phone, bio: e.bio, qualification: e.qualification,
    languages: e.languages, subjects: e.subjects, title: expertTitle(e.kind, e.rci_verified), rciNumber: e.rci_number,
    rulesAccepted: !!e.rules_accepted_at, sessionFeePaise: e.session_fee_paise, sessionMinutes: e.session_minutes,
    defaultMeetingLink: e.default_meeting_link, commissionPct: Number(e.commission_pct), status: e.status, experienceYears: e.experience_years,
    blockers: bookingBlockers({ kind: e.kind, status: e.status, rciVerified: e.rci_verified, policeVerified: e.police_verified,
      declaredRules: !!e.rules_accepted_at, vendorId: e.cashfree_vendor_id }),
  }
}

export async function updateProfile(db: Db, expertId: number, p: { bio: string | null; languages: string[]; defaultMeetingLink: string | null }) {
  if (p.defaultMeetingLink && !isMeetingLink(p.defaultMeetingLink)) throw new ExpertError('The meeting link must start with https://')
  await db.query(`UPDATE experts SET bio = $2, languages = $3, default_meeting_link = $4, updated_at = NOW() WHERE id = $1`,
    [expertId, p.bio?.trim() || null, p.languages, p.defaultMeetingLink?.trim() || null])
}

/** The expert's own declaration, ticked by them in their portal. */
export async function acceptRules(db: Db, expertId: number) {
  await db.query(`UPDATE experts SET rules_accepted_at = COALESCE(rules_accepted_at, NOW()), updated_at = NOW() WHERE id = $1`, [expertId])
}

export async function listSlots(db: Db, expertId: number, now: Date = new Date()) {
  const { rows } = await db.query<{ id: number; starts_at: Date; minutes: number; booking_status: BookingStatus | null }>(
    `SELECT s.id, s.starts_at, s.minutes,
       (SELECT b.status FROM expert_bookings b WHERE b.slot_id = s.id AND b.status IN ('pending_payment', 'confirmed', 'completed') LIMIT 1) AS booking_status
     FROM expert_slots s WHERE s.expert_id = $1 AND s.removed_at IS NULL AND s.starts_at > $2::timestamptz - interval '1 day' ORDER BY s.starts_at`,
    [expertId, now.toISOString()])
  return rows.map(r => ({ id: r.id, startsAt: r.starts_at.toISOString(), minutes: r.minutes, booked: r.booking_status }))
}

export async function addSlots(db: Db, expertId: number, kind: ExpertKind, starts: Date[], minutes: number, now: Date = new Date()) {
  if (kind === 'tutor' && minutes !== DOUBT_SESSION_MINUTES) throw new ExpertError(`A doubt session is ${DOUBT_SESSION_MINUTES} minutes.`)
  if (!(SESSION_MINUTES as readonly number[]).includes(minutes)) throw new ExpertError('A session is 30, 45 or 60 minutes.')
  for (const s of starts) {
    if (s.getTime() < now.getTime() + 3_600_000) throw new ExpertError('Session times must be at least an hour from now.')
    if (s.getTime() > now.getTime() + SLOTS_AHEAD_DAYS * 86_400_000) throw new ExpertError(`Add times up to ${SLOTS_AHEAD_DAYS} days ahead.`)
  }
  // Times may not overlap the expert's other times.
  const { rows: clash } = await db.query(
    `SELECT 1 FROM expert_slots s, unnest($2::timestamptz[]) AS n(t)
     WHERE s.expert_id = $1 AND s.removed_at IS NULL
       AND tstzrange(s.starts_at, s.starts_at + make_interval(mins => s.minutes)) && tstzrange(n.t, n.t + make_interval(mins => $3))
     LIMIT 1`, [expertId, starts.map(s => s.toISOString()), minutes])
  const sorted = [...starts].sort((a, b) => a.getTime() - b.getTime())
  const selfClash = sorted.some((s, i) => i > 0 && s.getTime() < sorted[i - 1].getTime() + minutes * 60_000)
  if (clash.length || selfClash) throw new ExpertError('Two of these times overlap. Pick times that don’t.')
  await db.query(
    `INSERT INTO expert_slots (expert_id, starts_at, minutes) SELECT $1, t, $3 FROM unnest($2::timestamptz[]) AS t`,
    [expertId, starts.map(s => s.toISOString()), minutes])
}

export async function removeSlot(db: Db, expertId: number, slotId: number) {
  const { rowCount } = await db.query(
    `UPDATE expert_slots s SET removed_at = NOW() WHERE s.id = $1 AND s.expert_id = $2 AND s.removed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM expert_bookings b WHERE b.slot_id = s.id AND b.status IN ('pending_payment', 'confirmed', 'completed'))`,
    [slotId, expertId])
  if (!rowCount) throw new ExpertError('This time is booked or already gone. Cancel the booking instead.', 409)
}

export async function listBookings(db: Db, expertId: number) {
  const { rows } = await db.query<{
    id: number; status: BookingStatus; starts_at: Date; minutes: number; child: string; grade: string | null
    note_for_expert: string | null; meeting_link: string | null; amount_paise: number
  }>(
    // Only the child's first name and class: the expert needs nothing more to run the session.
    `SELECT b.id, b.status, s.starts_at, s.minutes, split_part(st.name, ' ', 1) AS child, st.grade, b.note_for_expert, b.meeting_link, b.amount_paise
     FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN students st ON st.id = b.student_id
     WHERE b.expert_id = $1 AND b.status IN ('confirmed', 'completed', 'refund_due', 'refunded') ORDER BY s.starts_at DESC LIMIT 100`, [expertId])
  return rows.map(r => ({ id: r.id, status: r.status, startsAt: r.starts_at.toISOString(), minutes: r.minutes, child: r.child, grade: r.grade,
    note: r.note_for_expert, meetingLink: r.meeting_link, amountPaise: r.amount_paise }))
}

/** complete: after the start; cancel: before, with a full refund to the family; link: set the join link. */
export async function actOnBooking(pool: Tx, expertId: number, bookingId: number, a: { action: 'complete' | 'cancel' | 'link'; meetingLink?: string; reason?: string }, now: Date = new Date()) {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [b] } = await c.query<{ status: BookingStatus; starts_at: Date; school_id: number; parent_id: number; student_id: number; name: string }>(
      `SELECT b.status, s.starts_at, b.school_id, b.parent_id, b.student_id, e.name FROM expert_bookings b
       JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id WHERE b.id = $1 AND b.expert_id = $2 FOR UPDATE OF b`, [bookingId, expertId])
    if (!b) throw new ExpertError('Not found', 404)
    if (b.status !== 'confirmed') throw new ExpertError('Only a booked session can be changed.', 409)
    if (a.action === 'link') {
      if (!a.meetingLink || !isMeetingLink(a.meetingLink)) throw new ExpertError('The meeting link must start with https://')
      await c.query(`UPDATE expert_bookings SET meeting_link = $2, updated_at = NOW() WHERE id = $1`, [bookingId, a.meetingLink.trim()])
    } else if (a.action === 'complete') {
      if (b.starts_at > now) throw new ExpertError('Mark a session done after it starts.', 409)
      await c.query(`UPDATE expert_bookings SET status = 'completed', updated_at = NOW() WHERE id = $1`, [bookingId])
    } else {
      if (b.starts_at <= now) throw new ExpertError('A session that has started can’t be cancelled. Ask WLYL support.', 409)
      await c.query(`UPDATE expert_bookings SET status = 'refund_due', cancelled_by = 'expert', cancel_reason = $2, updated_at = NOW() WHERE id = $1`,
        [bookingId, a.reason?.trim().slice(0, 300) || null])
      await c.query(`UPDATE expert_payments SET refund_status = 'due', refund_note = 'The expert cancelled', updated_at = NOW() WHERE booking_id = $1 AND status = 'paid'`, [bookingId])
      await c.query(
        `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data) VALUES ($1, $2, 'expert_booking_cancelled', $3, $4, $5::jsonb)`,
        [b.school_id, b.parent_id, 'Session cancelled', `${b.name} had to cancel your session. You get a full refund, usually within 5 to 7 working days.`,
          JSON.stringify({ booking_id: bookingId, student_id: b.student_id })])
    }
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

export type BatchInput = {
  title: string; subject: string; grades: string[]; days: string[]; startTime: string; minutes: number
  monthlyFeePaise: number; seats: number; joinLink: string | null; description: string | null
  /** group: a batch of up to 25. personal (#671): one child, 30, 45 or 60 minutes on each chosen day, a monthly fee. */
  planType: 'group' | 'personal'
}

export async function listBatches(db: Db, expertId: number, now: Date = new Date()) {
  const { rows } = await db.query<{
    id: number; title: string; subject: string; grades: string[]; days: string[]; start_time: string; minutes: number
    monthly_fee_paise: number; seats: number; join_link: string | null; description: string | null; status: 'open' | 'closed'; plan_type: 'group' | 'personal'
  }>(`SELECT id, title, subject, grades, days, to_char(start_time, 'HH24:MI') AS start_time, minutes, monthly_fee_paise, seats, join_link, description, status, plan_type
      FROM tuition_batches WHERE expert_id = $1 ORDER BY status, created_at DESC`, [expertId])
  const { rows: roster } = await db.query<{ batch_id: number; child: string; grade: string | null; status: string; paid_through: string | null }>(
    `SELECT en.batch_id, split_part(st.name, ' ', 1) AS child, st.grade, en.status, en.paid_through FROM tuition_enrolments en
     JOIN students st ON st.id = en.student_id JOIN tuition_batches tb ON tb.id = en.batch_id
     WHERE tb.expert_id = $1 AND en.status IN ('active', 'stopped') ORDER BY st.name`, [expertId])
  const current = monthKey(now)
  return rows.map(r => ({
    id: r.id, title: r.title, subject: r.subject, grades: r.grades, days: r.days, startTime: r.start_time, minutes: r.minutes,
    monthlyFeePaise: r.monthly_fee_paise, seats: r.seats, joinLink: r.join_link, description: r.description, status: r.status, planType: r.plan_type,
    students: roster.filter(s => s.batch_id === r.id).map(s => ({ child: s.child, grade: s.grade, paidThrough: s.paid_through,
      current: !!s.paid_through && s.paid_through >= current, stopping: s.status === 'stopped' })),
  }))
}

function checkBatch(b: BatchInput) {
  if (b.planType === 'personal') {
    if (b.seats !== 1) throw new ExpertError('A one-to-one plan is for one student.')
    if (!(SESSION_MINUTES as readonly number[]).includes(b.minutes)) throw new ExpertError('A one-to-one plan is 30, 45 or 60 minutes a day.')
  }
  if (b.seats < 1 || b.seats > MAX_BATCH_SEATS) throw new ExpertError(`A batch can have 1 to ${MAX_BATCH_SEATS} students.`)
  if (b.joinLink && !isMeetingLink(b.joinLink)) throw new ExpertError('The class link must start with https://')
}

export async function createBatch(db: Db, expertId: number, kind: ExpertKind, b: BatchInput) {
  if (kind !== 'tutor') throw new ExpertError('Only tutors add tuition batches.', 403)
  checkBatch(b)
  const { rows: [row] } = await db.query<{ id: number }>(
    `INSERT INTO tuition_batches (expert_id, title, subject, grades, days, start_time, minutes, monthly_fee_paise, seats, join_link, description, plan_type)
     VALUES ($1, $2, $3, $4, $5, $6::time, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [expertId, b.title.trim(), b.subject.trim(), b.grades, b.days, b.startTime, b.minutes, b.monthlyFeePaise, b.seats, b.joinLink?.trim() || null, b.description?.trim() || null, b.planType])
  return row.id
}

/** Changes the link, description or seats. Fees, days and classes are fixed once a batch has students. */
export async function updateBatch(pool: Tx, expertId: number, batchId: number, u: { joinLink?: string | null; description?: string | null; seats?: number; close?: boolean }) {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [tb] } = await c.query<{ status: string; title: string; name: string; plan_type: string }>(
      `SELECT tb.status, tb.title, tb.plan_type, e.name FROM tuition_batches tb JOIN experts e ON e.id = tb.expert_id WHERE tb.id = $1 AND tb.expert_id = $2 FOR UPDATE OF tb`, [batchId, expertId])
    if (!tb) throw new ExpertError('Not found', 404)
    if (u.joinLink !== undefined && u.joinLink && !isMeetingLink(u.joinLink)) throw new ExpertError('The class link must start with https://')
    if (u.seats !== undefined && tb.plan_type === 'personal' && u.seats !== 1) throw new ExpertError('A one-to-one plan is for one student.')
    if (u.seats !== undefined) {
      const { rows: [{ n }] } = await c.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM tuition_enrolments WHERE batch_id = $1 AND status IN ('pending_payment', 'active')`, [batchId])
      if (u.seats < n || u.seats > MAX_BATCH_SEATS) throw new ExpertError(`Seats must be between ${Math.max(1, n)} and ${MAX_BATCH_SEATS}.`)
    }
    await c.query(
      `UPDATE tuition_batches SET join_link = CASE WHEN $3 THEN $4 ELSE join_link END, description = CASE WHEN $5 THEN $6 ELSE description END,
         seats = COALESCE($7, seats), status = CASE WHEN $8 THEN 'closed' ELSE status END, updated_at = NOW() WHERE id = $1 AND expert_id = $2`,
      [batchId, expertId, u.joinLink !== undefined, u.joinLink?.trim() || null, u.description !== undefined, u.description?.trim() || null, u.seats ?? null, !!u.close])
    if (u.close && tb.status === 'open') {
      // The tutor stops the class: families who paid for this month or ahead get a refund for what is left.
      const { rows: hit } = await c.query<{ id: number; parent_id: number; school_id: number; student_id: number }>(
        `UPDATE tuition_enrolments SET status = 'refund_due', updated_at = NOW()
         WHERE batch_id = $1 AND status IN ('active', 'stopped') AND paid_through >= $2 RETURNING id, parent_id, school_id, student_id`, [batchId, monthKey()])
      await c.query(`UPDATE tuition_enrolments SET status = 'cancelled', hold_until = NULL, updated_at = NOW() WHERE batch_id = $1 AND status IN ('pending_payment', 'active', 'stopped')`, [batchId])
      for (const h of hit) {
        await c.query(`UPDATE expert_payments SET refund_status = 'due', refund_note = 'The tutor closed the class', updated_at = NOW()
                       WHERE enrolment_id = $1 AND status = 'paid' AND month >= $2`, [h.id, monthKey()])
        await c.query(
          `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data) VALUES ($1, $2, 'expert_tuition_closed', $3, $4, $5::jsonb)`,
          [h.school_id, h.parent_id, 'Tuition class closed', `${tb.name} has closed ${tb.title}. WLYL will refund what you paid for the rest of the month.`,
            JSON.stringify({ enrolment_id: h.id, student_id: h.student_id })])
      }
    }
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}
