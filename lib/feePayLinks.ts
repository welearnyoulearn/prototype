// Parents paying school fees online, into the school's own Cashfree account (#652).
//
// A parent picks bills and an amount in the parent portal. We make a Cashfree payment link for exactly that amount
// with the school's keys and send the parent to it (on a phone it opens their UPI app). When the money arrives,
// the payment is recorded as a completed fee payment with a receipt, split oldest bill first, and the parent gets
// the usual "Payment Confirmed" email. No one at the school has to approve it.
//
// As with WLYL's own bills (lib/billPayLinks.ts), what we believe about a payment always comes from Cashfree's API
// (the link and its paid orders), never from a webhook body or a browser: those only tell us which link to look at.
// Each paid Cashfree order is recorded once (fee_pay_orders), so repeated webhooks and syncs are harmless.
import { randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import pool from './db'
import { cancelLink, createLink, getLink, getPaidLinkOrders, type CashfreeConfig, type CashfreeLinkOrder } from './cashfree'
import { FEE_LINK_ID } from './cashfreeWebhook'
import { feePayTablesReady, schoolCashfreeForPayments, schoolCashfreeKeys } from './schoolCashfree'
import { allocateOldestFirst } from './feePayAllocate'
import { ledgerStatusSql } from './feeLedgerStatus'
import { lockLedgerYears } from './feeRollover'
import { oldestBillFirstSql } from './feeBillOrder'
import { todayIST } from './istDate'
import { sendFeePaymentConfirmedEmail } from './email'

// A parent pays straight away, so a link doesn't need to live long. The daily cron catches anything late.
const LINK_MINUTES = 120
const paise = (n: number | string) => Math.round(Number(n) * 100)
const rupees = (p: number) => p / 100

export class FeePayError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

type Db = Pool | PoolClient
type TxnRow = { id: number; link_id: string; school_id: number; student_id: number; ledger_ids: number[]; env: string | null; status: string; amount: number; parent_email: string | null; parent_name: string | null }

async function txnRow(linkId: string, db: Db = pool): Promise<TxnRow | null> {
  const { rows: [row] } = await db.query<TxnRow>(
    `SELECT id, cashfree_order_id AS link_id, school_id, student_id, ledger_ids, env, status, amount::float8 AS amount, parent_email, parent_name
     FROM payment_transactions WHERE cashfree_order_id = $1`, [linkId])
  return row ?? null
}

// ── Recording a paid order ──────────────────────────────────────────────────

// Records one paid Cashfree order as completed fee payments. Returns false when it was already recorded.
// Money that none of the bills can take any more is kept on the order as refund_due, for the school to return.
export async function recordFeeOrder(txn: TxnRow, order: Pick<CashfreeLinkOrder, 'order_id' | 'order_amount'> & Partial<Pick<CashfreeLinkOrder, 'cf_order_id'>>): Promise<boolean> {
  const amount = paise(order.order_amount)
  if (!order.order_id || !(amount > 0)) return false
  const c = await pool.connect()
  let receipt: string | null = null
  let applied = 0
  let left = 0
  try {
    await c.query('BEGIN')
    // Year locks first, then rows: the same order as every other fee write (lib/feeRollover.ts).
    await lockLedgerYears(c, txn.ledger_ids)
    const claimed = await c.query(
      `INSERT INTO fee_pay_orders (order_id, transaction_id, school_id, student_id, amount) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
      [order.order_id, txn.id, txn.school_id, txn.student_id, rupees(amount)])
    if (!claimed.rowCount) { await c.query('ROLLBACK'); return false }

    const { rows: bills } = await c.query<{ id: number; balance: number }>(
      `SELECT l.id, GREATEST(l.amount_due - COALESCE(l.waiver_amount, 0) - l.amount_paid, 0)::float8 AS balance
       FROM student_fee_ledger l
       WHERE l.id = ANY($1) AND l.school_id = $2 AND l.student_id = $3
       ORDER BY ${oldestBillFirstSql('l')}
       FOR UPDATE`, [txn.ledger_ids, txn.school_id, txn.student_id])
    const allocation = allocateOldestFirst(amount, bills.map(b => ({ id: b.id, balance: paise(b.balance) })))
    const parts = allocation.parts
    left = allocation.left

    if (parts.length) {
      const { rows: [seq] } = await c.query<{ n: string }>(`SELECT nextval('receipt_number_seq') AS n`)
      const year = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' })
      receipt = `RCP-${String(txn.school_id).padStart(3, '0')}-${year}-${String(seq.n).padStart(6, '0')}`
      const ref = order.cf_order_id != null ? String(order.cf_order_id) : order.order_id
      const note = `Paid online through Cashfree · link ${txn.link_id} · order ${order.order_id}`
      for (const part of parts) {
        await c.query(
          `INSERT INTO fee_payments (school_id, student_id, ledger_id, amount, payment_mode, payment_status, receipt_number,
             transaction_ref, paid_date, collected_by_name, notes, verified_by, verified_at)
           VALUES ($1, $2, $3, $4, 'online', 'completed', $5, $6, $7::date, 'Cashfree (paid online)', $8, 'Cashfree', NOW())`,
          [txn.school_id, txn.student_id, part.id, rupees(part.amount), receipt, ref.slice(0, 200), todayIST(), note])
        await c.query(
          `UPDATE student_fee_ledger
           SET amount_paid = amount_paid + $1,
               status = ${ledgerStatusSql({ due: 'amount_due', paid: 'amount_paid + $1', waiver: 'waiver_amount' })}
           WHERE id = $2`, [rupees(part.amount), part.id])
        applied += part.amount
      }
    }
    await c.query(`UPDATE fee_pay_orders SET applied = $2, refund_due = $3, receipt_number = $4 WHERE order_id = $1`,
      [order.order_id, rupees(applied), rupees(left), receipt])
    await c.query(
      `UPDATE payment_transactions SET refund_due = refund_due + $2, cashfree_payment_id = COALESCE(cashfree_payment_id, $3), updated_at = NOW() WHERE id = $1`,
      [txn.id, rupees(left), order.cf_order_id != null ? String(order.cf_order_id).slice(0, 100) : null])
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
  if (receipt) await emailReceipt(txn, receipt, applied).catch(err => console.error('[feePayLinks] receipt email failed', txn.link_id, err))
  if (left > 0) console.warn('[feePayLinks] payment more than the bills could take, refund due', txn.link_id, order.order_id, rupees(left))
  return true
}

async function emailReceipt(txn: TxnRow, receipt: string, applied: number): Promise<void> {
  const { rows } = await pool.query<{ category_name: string; period_label: string | null; student_name: string; school_name: string; parent_email: string | null; parent_name: string | null }>(
    `SELECT fc.name AS category_name, l.period_label, s.name AS student_name, sc.name AS school_name, s.parent_email, s.parent_name
     FROM fee_payments fp
     JOIN student_fee_ledger l ON l.id = fp.ledger_id
     JOIN fee_categories fc ON fc.id = l.fee_category_id
     JOIN students s ON s.id = fp.student_id
     JOIN schools sc ON sc.id = fp.school_id
     WHERE fp.receipt_number = $1 AND fp.school_id = $2 ORDER BY fp.id`, [receipt, txn.school_id])
  const to = txn.parent_email || rows[0]?.parent_email
  if (!rows.length || !to) return
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean) as string[])].join(', ')
  await sendFeePaymentConfirmedEmail({
    to, schoolId: txn.school_id,
    parentName: txn.parent_name || rows[0].parent_name || 'Parent',
    studentName: rows[0].student_name, schoolName: rows[0].school_name,
    receiptNumber: receipt, amount: rupees(applied),
    categoryName: uniq(rows.map(r => r.category_name)), periodLabel: uniq(rows.map(r => r.period_label)) || '—',
    paymentMode: 'online', paidDate: todayIST(), verifiedBy: 'Cashfree (paid online)',
  })
}

// ── Syncing with Cashfree ───────────────────────────────────────────────────

// Reads one link and its paid orders from Cashfree and records any payment not yet recorded.
// Returns how many new payments were recorded. Needs the school's keys; a link made in the other mode is left alone.
export async function syncFeePayLink(linkId: string, cfg?: CashfreeConfig | null): Promise<number> {
  if (!FEE_LINK_ID.test(linkId)) return 0
  await feePayTablesReady()
  const row = await txnRow(linkId)
  if (!row) return 0
  const keys = cfg === undefined ? await schoolCashfreeKeys(row.school_id) : cfg
  if (!keys || (row.env && keys.env !== row.env)) return 0
  const link = await getLink(keys, linkId)
  let recorded = 0
  if (paise(link.link_amount_paid ?? 0) > 0) {
    for (const order of await getPaidLinkOrders(keys, linkId)) {
      if (order.order_status !== 'PAID') continue
      if (await recordFeeOrder(row, order)) recorded++
    }
  }
  await pool.query(
    `UPDATE payment_transactions SET status = $2, amount_paid = $3, checked_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [row.id, (link.link_status || row.status).slice(0, 30), link.link_amount_paid ?? 0])
  return recorded
}

const OPEN = `status IN ('PENDING', 'ACTIVE', 'PARTIALLY_PAID')`

async function syncRows(rows: { link_id: string; school_id: number }[]): Promise<{ recorded: number; failed: number }> {
  const keys = new Map<number, CashfreeConfig | null>()
  let recorded = 0, failed = 0
  for (const r of rows) {
    try {
      if (!keys.has(r.school_id)) keys.set(r.school_id, await schoolCashfreeKeys(r.school_id))
      recorded += await syncFeePayLink(r.link_id, keys.get(r.school_id) ?? null)
    } catch (err) {
      failed++
      console.error('[feePayLinks] sync failed', r.link_id, err instanceof Error ? err.message : err)
    }
  }
  return { recorded, failed }
}

// Daily, from the billing cron (app/api/cron/billing): catches any payment whose webhook never arrived.
export async function syncOpenFeePayLinks(): Promise<{ checked: number; recorded: number; failed: number }> {
  await feePayTablesReady()
  const { rows } = await pool.query<{ link_id: string; school_id: number }>(
    `SELECT cashfree_order_id AS link_id, school_id FROM payment_transactions
     WHERE cashfree_order_id LIKE 'wlyl-fee-%' AND (${OPEN} OR checked_at IS NULL OR checked_at < payment_link_expiry)
       AND created_at > NOW() - INTERVAL '40 days'
     ORDER BY id LIMIT 300`)
  return { checked: rows.length, ...await syncRows(rows) }
}

// Every link this student still has open, so a payment that just went through is counted before another starts.
async function syncStudentFeeLinks(schoolId: number, studentId: number): Promise<void> {
  const { rows } = await pool.query<{ link_id: string; school_id: number }>(
    `SELECT cashfree_order_id AS link_id, school_id FROM payment_transactions
     WHERE school_id = $1 AND student_id = $2 AND cashfree_order_id LIKE 'wlyl-fee-%' AND ${OPEN}`, [schoolId, studentId])
  const { failed } = await syncRows(rows)
  if (failed) throw new FeePayError('We could not check your earlier payment with Cashfree. Try again in a minute.', 503)
}

// ── Starting a payment ──────────────────────────────────────────────────────

const mobile = (p: string | null | undefined) => { const d = (p ?? '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : null }
const appUrl = () => (process.env.APP_URL || '').replace(/\/+$/, '')
const returnUrl = (linkId: string) => appUrl() ? `${appUrl()}/pay/done?link=${encodeURIComponent(linkId)}` : null
// Cashfree only calls https addresses.
const notifyUrl = () => appUrl().startsWith('https://') ? `${appUrl()}/api/payments/cashfree/webhook` : null

export type FeePayStart = { url: string; amount: number; expiresAt: string }

// Makes a Cashfree link for these bills and this amount, after closing any link the student still has open.
// The caller has checked that this parent may pay for this student. Throws FeePayError with a message for the parent.
export async function startFeePayment(p: { schoolId: number; studentId: number; parentId: number; ledgerIds: number[]; amount: number }): Promise<FeePayStart> {
  await feePayTablesReady()
  const amount = paise(p.amount)
  if (!(amount > 0)) throw new FeePayError('Enter an amount to pay.')
  const ids = [...new Set(p.ledgerIds.map(Number))].filter(n => Number.isInteger(n) && n > 0)
  if (!ids.length || ids.length > 60) throw new FeePayError('Choose the fees to pay.')
  const cfg = await schoolCashfreeForPayments(p.schoolId)
  if (!cfg) throw new FeePayError('Online payment is not set up for this school yet.', 409)

  await syncStudentFeeLinks(p.schoolId, p.studentId)

  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    // One payment being started per student at a time, so two taps never make two live links.
    await c.query(`SELECT pg_advisory_xact_lock(652, $1)`, [p.studentId])

    const { rows: open } = await c.query<{ id: number; link_id: string; env: string | null }>(
      `SELECT id, cashfree_order_id AS link_id, env FROM payment_transactions
       WHERE school_id = $1 AND student_id = $2 AND cashfree_order_id LIKE 'wlyl-fee-%' AND ${OPEN}`, [p.schoolId, p.studentId])
    for (const o of open) {
      if (o.env && o.env !== cfg.env) continue
      try {
        const done = await cancelLink(cfg, o.link_id)
        await c.query(`UPDATE payment_transactions SET status = $2, checked_at = NOW(), updated_at = NOW() WHERE id = $1`, [o.id, (done.link_status || 'CANCELLED').slice(0, 30)])
      } catch (err) {
        // It may have just been paid: never leave two links that could both take money.
        console.error('[feePayLinks] could not close an earlier link', o.link_id, err instanceof Error ? err.message : err)
        throw new FeePayError('Your earlier payment is still being processed. Try again in a minute.', 409)
      }
    }

    const { rows: bills } = await c.query<{ id: number; balance: number }>(
      `SELECT l.id, GREATEST(l.amount_due - COALESCE(l.waiver_amount, 0) - l.amount_paid, 0)::float8 AS balance
       FROM student_fee_ledger l
       WHERE l.id = ANY($1) AND l.school_id = $2 AND l.student_id = $3 AND l.status NOT IN ('paid', 'waived')
       FOR UPDATE`, [ids, p.schoolId, p.studentId])
    if (bills.length !== ids.length) throw new FeePayError('One of these fees is already paid. Refresh and try again.', 409)
    // Payments the parent reported by UPI that the school hasn't checked yet still count against the bill.
    const { rows: pending } = await c.query<{ ledger_id: number; total: number }>(
      `SELECT ledger_id, SUM(amount)::float8 AS total FROM fee_payments
       WHERE ledger_id = ANY($1) AND payment_status = 'pending_verification' GROUP BY ledger_id`, [ids])
    const pendingOf = new Map(pending.map(r => [r.ledger_id, paise(r.total)]))
    const payable = bills.reduce((s, b) => s + Math.max(0, paise(b.balance) - (pendingOf.get(b.id) ?? 0)), 0)
    if (payable <= 0) throw new FeePayError('Nothing is left to pay on these fees. A payment may already be waiting for the school to check.', 409)
    if (amount > payable) throw new FeePayError(`You can pay up to ₹${rupees(payable).toLocaleString('en-IN')} for these fees.`)

    const { rows: [who] } = await c.query<{ parent_name: string | null; parent_email: string | null; parent_phone: string | null; s_parent_name: string | null; s_parent_email: string | null; s_parent_phone: string | null; student_name: string; school_name: string }>(
      `SELECT pa.name AS parent_name, pa.email AS parent_email, pa.phone AS parent_phone,
              s.parent_name AS s_parent_name, s.parent_email AS s_parent_email, s.parent_phone AS s_parent_phone,
              s.name AS student_name, sc.name AS school_name
       FROM students s JOIN schools sc ON sc.id = s.school_id
       LEFT JOIN parents pa ON pa.id = $3
       WHERE s.id = $1 AND s.school_id = $2`, [p.studentId, p.schoolId, p.parentId])
    if (!who) throw new FeePayError('Student not found', 404)
    const phone = mobile(who.parent_phone) ?? mobile(who.s_parent_phone)
    if (!phone) throw new FeePayError('Cashfree needs your mobile number. Ask the school to add it to your details, then try again.', 409)
    const name = (who.parent_name || who.s_parent_name || 'Parent').trim()
    const email = (who.parent_email || who.s_parent_email || '').trim() || null

    const { rows: [seq] } = await c.query<{ id: number }>(`SELECT nextval(pg_get_serial_sequence('payment_transactions', 'id'))::int AS id`)
    const linkId = `wlyl-fee-${p.schoolId}-${seq.id}-${randomBytes(4).toString('hex')}`
    const expiresAt = new Date(Date.now() + LINK_MINUTES * 60_000)
    await c.query(
      `INSERT INTO payment_transactions (id, school_id, student_id, ledger_ids, cashfree_order_id, amount, status, idempotency_key,
         payment_link_expiry, parent_name, parent_phone, parent_email, parent_id, env)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $5, $7, $8, $9, $10, $11, $12)`,
      [seq.id, p.schoolId, p.studentId, ids, linkId, rupees(amount), expiresAt.toISOString(), name.slice(0, 255), phone, email, p.parentId, cfg.env])
    const link = await createLink(cfg, {
      linkId, amount: rupees(amount),
      purpose: `School fees for ${who.student_name} at ${who.school_name}`,
      customer: { name, phone, email }, expiresAt, notifyUrl: notifyUrl(), returnUrl: returnUrl(linkId),
      notes: { school_id: String(p.schoolId), student_id: String(p.studentId), bills: ids.join(' ').slice(0, 200) },
      methods: process.env.CASHFREE_FEE_PAYMENT_METHODS?.trim() || 'upi',
    })
    await c.query(
      `UPDATE payment_transactions SET payment_link = $2, cf_link_id = $3, status = $4, updated_at = NOW() WHERE id = $1`,
      [seq.id, link.link_url, link.cf_link_id != null ? String(link.cf_link_id) : null, (link.link_status || 'ACTIVE').slice(0, 30)])
    await c.query('COMMIT')
    return { url: link.link_url, amount: rupees(amount), expiresAt: expiresAt.toISOString() }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

// ── For the return page and the school's screen ─────────────────────────────

// For the page Cashfree sends the parent back to: look at the link, then say whether it is paid.
// Answers only paid / not yet and the amount, nothing about the student or school.
export async function feeLinkOutcome(linkId: string): Promise<{ found: boolean; paid: boolean; amount: number | null }> {
  if (!FEE_LINK_ID.test(linkId)) return { found: false, paid: false, amount: null }
  await feePayTablesReady()
  if (!await txnRow(linkId)) return { found: false, paid: false, amount: null }
  await syncFeePayLink(linkId).catch(err => console.error('[feePayLinks] return sync failed', linkId, err instanceof Error ? err.message : err))
  const { rows: [r] } = await pool.query<{ paid: boolean; amount: number }>(
    `SELECT EXISTS (SELECT 1 FROM fee_pay_orders o WHERE o.transaction_id = t.id) AS paid, t.amount::float8 AS amount
     FROM payment_transactions t WHERE t.cashfree_order_id = $1`, [linkId])
  return { found: true, paid: !!r?.paid, amount: r?.amount ?? null }
}

export type OnlineFeePayment = {
  orderId: string; studentName: string; grade: string | null; section: string | null
  amount: number; applied: number; refundDue: number; receiptNumber: string | null; recordedAt: string; env: string | null
}

// The school's latest online payments, with any that need a refund.
export async function recentOnlineFeePayments(schoolId: number, limit = 25): Promise<OnlineFeePayment[]> {
  await feePayTablesReady()
  const { rows } = await pool.query<OnlineFeePayment>(
    `SELECT o.order_id AS "orderId", s.name AS "studentName", s.grade, s.section,
            o.amount::float8 AS amount, o.applied::float8 AS applied, o.refund_due::float8 AS "refundDue",
            o.receipt_number AS "receiptNumber", o.recorded_at::text AS "recordedAt", t.env
     FROM fee_pay_orders o
     JOIN students s ON s.id = o.student_id
     JOIN payment_transactions t ON t.id = o.transaction_id
     WHERE o.school_id = $1
     ORDER BY (o.refund_due > 0) DESC, o.recorded_at DESC
     LIMIT $2`, [schoolId, limit])
  return rows
}
