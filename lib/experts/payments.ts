// Experts (#666): payment links for sessions and tuition months, confirming a payment, and the payout split.
// Flow: WLYL makes a Cashfree payment link → the parent pays → Cashfree's webhook (or the parent's "I've paid"
// check) makes us read the link back from Cashfree → the booking or month is confirmed → Easy Split sends the
// expert's share to their vendor account. A payment that arrives after the slot or seat went to someone else
// is marked for refund instead.
import { randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import * as cf from './cashfree'
import { HOLD_MINUTES, monthLabel, split } from './rules'

type Db = Pick<Pool, 'query'>

/** The Cashfree calls we need, so tests can pass a fake. */
export type Gateway = {
  createLink: (l: Parameters<typeof cf.createLink>[1]) => Promise<cf.CashfreeLink>
  getLink: (linkId: string) => Promise<cf.CashfreeLink>
  getPaidLinkOrders: (linkId: string) => Promise<cf.CashfreeLinkOrder[]>
  cancelLink: (linkId: string) => Promise<unknown>
  splitOrder: (orderId: string, vendorId: string, expertPct: number, tags: Record<string, string>) => Promise<unknown>
}

export function cashfreeGateway(): Gateway | null {
  const cfg = cf.cashfreeConfig()
  if (!cfg) return null
  return {
    createLink: l => cf.createLink(cfg, l),
    getLink: id => cf.getLink(cfg, id),
    getPaidLinkOrders: id => cf.getPaidLinkOrders(cfg, id),
    cancelLink: id => cf.cancelLink(cfg, id),
    splitOrder: (o, v, p, t) => cf.splitOrder(cfg, o, v, p, t),
  }
}

export class PaymentSetupError extends Error {}

export type NewPayment = {
  purpose: 'session' | 'tuition'
  bookingId?: number
  enrolmentId?: number
  month?: string
  expertId: number
  parentId: number
  amountPaise: number
  commissionPct: number
  description: string
  expiresAt: Date
}

/**
 * Records a payment and makes its Cashfree link, inside the caller's transaction. If Cashfree refuses, the error
 * is thrown and the caller rolls back, so no booking is left holding a slot without a link.
 */
export async function createPayment(c: PoolClient, gw: Gateway, p: NewPayment, urls: { appUrl: string; returnPath: string }) {
  const { rows: [parent] } = await c.query<{ name: string; phone: string | null; email: string | null }>(
    `SELECT name, phone, email FROM parents WHERE id = $1`, [p.parentId])
  const phone = (parent?.phone ?? '').replace(/\D/g, '').slice(-10)
  if (phone.length !== 10) throw new PaymentSetupError('Add your 10-digit mobile number in Profile first. The payment page needs it.')
  const { commissionPaise } = split(p.amountPaise, p.commissionPct)
  const linkId = `wlyl-exp-PENDING-${randomBytes(4).toString('hex')}`
  const { rows: [row] } = await c.query<{ id: number }>(
    `INSERT INTO expert_payments (purpose, booking_id, enrolment_id, month, expert_id, parent_id, amount_paise, commission_paise, link_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [p.purpose, p.bookingId ?? null, p.enrolmentId ?? null, p.month ?? null, p.expertId, p.parentId, p.amountPaise, commissionPaise, linkId])
  const finalId = `wlyl-exp-${row.id}-${randomBytes(4).toString('hex')}`
  const link = await gw.createLink({
    linkId: finalId,
    amountPaise: p.amountPaise,
    purpose: p.description,
    customer: { name: parent.name, phone, email: parent.email },
    expiresAt: p.expiresAt,
    notifyUrl: `${urls.appUrl}/api/experts/cashfree/webhook`,
    returnUrl: `${urls.appUrl}${urls.returnPath}`,
    notes: { payment_id: String(row.id), purpose: p.purpose },
  })
  await c.query(`UPDATE expert_payments SET link_id = $2, link_url = $3 WHERE id = $1`, [row.id, finalId, link.link_url])
  return { paymentId: row.id, linkId: finalId, payUrl: link.link_url }
}

export const holdUntil = (now: Date = new Date()) => new Date(now.getTime() + HOLD_MINUTES * 60_000)

/** Frees slots and seats whose payment didn't come in time. Safe to call often. */
export async function releaseExpiredHolds(db: Db): Promise<void> {
  await db.query(
    `UPDATE expert_bookings SET status = 'cancelled', cancelled_by = 'system', cancel_reason = 'Not paid in time', hold_until = NULL, updated_at = NOW()
     WHERE status = 'pending_payment' AND hold_until < NOW()`)
  await db.query(
    `UPDATE tuition_enrolments SET status = 'cancelled', hold_until = NULL, updated_at = NOW()
     WHERE status = 'pending_payment' AND hold_until < NOW()`)
}

export type ConfirmResult = { state: 'paid' | 'already_paid' | 'refund_due' | 'not_paid' | 'expired' | 'unknown' }

type PaymentRow = {
  id: number; purpose: 'session' | 'tuition'; booking_id: number | null; enrolment_id: number | null; month: string | null
  expert_id: number; parent_id: number; amount_paise: number; commission_paise: number; link_id: string; status: string
}

/**
 * Reads a payment link back from Cashfree and, if it is paid in full, confirms what it paid for. Idempotent:
 * the webhook and the parent's check can both call it, in any order, any number of times.
 */
export async function confirmPayment(pool: Pick<Pool, 'connect' | 'query'>, gw: Gateway, linkId: string): Promise<ConfirmResult> {
  const { rows: [pay] } = await pool.query<PaymentRow>(`SELECT * FROM expert_payments WHERE link_id = $1`, [linkId])
  if (!pay) return { state: 'unknown' }
  if (pay.status === 'paid') return { state: 'already_paid' }

  const link = await gw.getLink(linkId)
  if (link.link_status === 'EXPIRED' || link.link_status === 'CANCELLED') {
    await pool.query(`UPDATE expert_payments SET status = 'expired', updated_at = NOW() WHERE id = $1 AND status = 'created'`, [pay.id])
    return { state: 'expired' }
  }
  if (link.link_status !== 'PAID' || Math.round(link.link_amount_paid * 100) < pay.amount_paise) return { state: 'not_paid' }
  const [order] = await gw.getPaidLinkOrders(linkId)

  const c = await pool.connect()
  let outcome: ConfirmResult = { state: 'paid' }
  try {
    await c.query('BEGIN')
    const { rows: [locked] } = await c.query<{ status: string }>(`SELECT status FROM expert_payments WHERE id = $1 FOR UPDATE`, [pay.id])
    if (locked.status === 'paid') { await c.query('ROLLBACK'); return { state: 'already_paid' } }
    await c.query(`UPDATE expert_payments SET status = 'paid', paid_at = NOW(), cf_order_id = $2, updated_at = NOW() WHERE id = $1`,
      [pay.id, order?.order_id ?? null])
    const ok = pay.purpose === 'session' ? await confirmBooking(c, pay) : await confirmTuition(c, pay)
    if (!ok) {
      await c.query(`UPDATE expert_payments SET refund_status = 'due', refund_note = 'Paid after the place went to someone else', updated_at = NOW() WHERE id = $1`, [pay.id])
      outcome = { state: 'refund_due' }
    }
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }

  if (outcome.state === 'paid' && order?.order_id) await payExpert(pool, gw, pay.id)
  return outcome
}

async function confirmBooking(c: PoolClient, pay: PaymentRow): Promise<boolean> {
  const { rows: [b] } = await c.query<{ id: number; status: string; slot_id: number; student_id: number; school_id: number; starts_at: Date; name: string }>(
    `SELECT b.id, b.status, b.slot_id, b.student_id, b.school_id, s.starts_at, e.name
     FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id WHERE b.id = $1 FOR UPDATE OF b`, [pay.booking_id])
  if (!b) return false
  if (b.status === 'pending_payment' || b.status === 'cancelled') {
    // A late payment still wins the slot if nobody else has it.
    const { rows: [taken] } = await c.query(
      `SELECT 1 FROM expert_bookings WHERE slot_id = $1 AND id <> $2 AND status IN ('pending_payment', 'confirmed', 'completed')`, [b.slot_id, b.id])
    if (taken) {
      await c.query(`UPDATE expert_bookings SET status = 'refund_due', cancel_reason = 'Paid after the slot went to someone else', updated_at = NOW() WHERE id = $1`, [b.id])
      return false
    }
    await c.query(
      `UPDATE expert_bookings b SET status = 'confirmed', hold_until = NULL, cancelled_by = NULL, cancel_reason = NULL, updated_at = NOW(),
         meeting_link = COALESCE(b.meeting_link, e.default_meeting_link)
       FROM experts e WHERE e.id = b.expert_id AND b.id = $1`, [b.id])
    const when = b.starts_at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    await c.query(
      `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data) VALUES ($1, $2, 'expert_booking_confirmed', $3, $4, $5::jsonb)`,
      [b.school_id, pay.parent_id, 'Session booked', `Your session with ${b.name} on ${when} is booked. The join link shows in WLYL 15 minutes before it starts.`,
        JSON.stringify({ booking_id: b.id, student_id: b.student_id })])
    return true
  }
  return b.status === 'confirmed' || b.status === 'completed'
}

async function confirmTuition(c: PoolClient, pay: PaymentRow): Promise<boolean> {
  const { rows: [en] } = await c.query<{ id: number; status: string; batch_id: number; school_id: number; student_id: number; paid_through: string | null; seats: number; title: string }>(
    `SELECT en.id, en.status, en.batch_id, en.school_id, en.student_id, en.paid_through, tb.seats, tb.title
     FROM tuition_enrolments en JOIN tuition_batches tb ON tb.id = en.batch_id WHERE en.id = $1 FOR UPDATE OF en`, [pay.enrolment_id])
  if (!en) return false
  // Lock the batch so two last payments can't both take the last seat.
  await c.query(`SELECT 1 FROM tuition_batches WHERE id = $1 FOR UPDATE`, [en.batch_id])
  if (en.status === 'pending_payment' || en.status === 'cancelled') {
    const { rows: [{ n }] } = await c.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM tuition_enrolments WHERE batch_id = $1 AND id <> $2 AND status IN ('pending_payment', 'active')`, [en.batch_id, en.id])
    const { rows: [dupe] } = await c.query(
      `SELECT 1 FROM tuition_enrolments WHERE batch_id = $1 AND student_id = $2 AND id <> $3 AND status IN ('pending_payment', 'active')`, [en.batch_id, en.student_id, en.id])
    if (n >= en.seats || dupe) {
      await c.query(`UPDATE tuition_enrolments SET status = 'refund_due', updated_at = NOW() WHERE id = $1`, [en.id])
      return false
    }
  } else if (en.status !== 'active' && en.status !== 'stopped') {
    return false
  }
  const through = !en.paid_through || pay.month! > en.paid_through ? pay.month! : en.paid_through
  await c.query(`UPDATE tuition_enrolments SET status = 'active', paid_through = $2, hold_until = NULL, updated_at = NOW() WHERE id = $1`, [en.id, through])
  await c.query(
    `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data) VALUES ($1, $2, 'expert_tuition_paid', $3, $4, $5::jsonb)`,
    [en.school_id, pay.parent_id, 'Tuition paid', `${en.title} is paid for ${monthLabel(pay.month!)}. The class link is in your child's WLYL portal.`,
      JSON.stringify({ enrolment_id: en.id, student_id: en.student_id })])
  return true
}

/** Sends the expert's share with Easy Split. A failure is kept for the platform admin to retry; the booking stands. */
export async function payExpert(db: Db, gw: Gateway, paymentId: number): Promise<'done' | 'failed' | 'skipped'> {
  const { rows: [p] } = await db.query<{ cf_order_id: string | null; split_status: string; refund_status: string; vendor: string | null; pct: string; status: string }>(
    `SELECT p.cf_order_id, p.split_status, p.refund_status, p.status, e.cashfree_vendor_id AS vendor, e.commission_pct AS pct
     FROM expert_payments p JOIN experts e ON e.id = p.expert_id WHERE p.id = $1`, [paymentId])
  if (!p || p.status !== 'paid' || p.split_status === 'done' || p.refund_status !== 'none' || !p.cf_order_id) return 'skipped'
  if (!p.vendor) {
    await db.query(`UPDATE expert_payments SET split_status = 'failed', split_error = 'No vendor account', updated_at = NOW() WHERE id = $1`, [paymentId])
    return 'failed'
  }
  try {
    await gw.splitOrder(p.cf_order_id, p.vendor, 100 - Number(p.pct), { payment_id: String(paymentId) })
    await db.query(`UPDATE expert_payments SET split_status = 'done', split_error = NULL, updated_at = NOW() WHERE id = $1`, [paymentId])
    return 'done'
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : 'Split failed'
    console.error('[experts] split failed', paymentId, message)
    await db.query(`UPDATE expert_payments SET split_status = 'failed', split_error = $2, updated_at = NOW() WHERE id = $1`, [paymentId, message])
    return 'failed'
  }
}
