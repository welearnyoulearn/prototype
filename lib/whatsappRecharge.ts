// A school recharging its WhatsApp credit online, through Cashfree. The school chooses a recharge amount
// (say ₹100) and pays it plus GST. WLYL keeps a platform fee on every recharge (5%, Platform Admin can
// change it) and the rest becomes credit (₹95). Once Cashfree confirms the order PAID the wallet is
// credited (once, keyed by the order id) — any negative balance is paid off first (the wallet is one number).
import { randomBytes } from 'crypto'
import pool from './db'
import { cashfreeMode, createOrder, getOrder, getSuccessfulPayment, isCashfreeConfigured, type CashfreeMode } from './cashfree'
import { addCredit } from './whatsappWallet'
import { resumePausedCampaigns } from './whatsappCampaigns'
import { createRechargeBill, todayIST } from './bills'

export const GST_RATE = 0.18
export const RECHARGE_MIN = 100
export const RECHARGE_MAX = 100_000

const r2 = (n: number) => Math.round(n * 100) / 100
export const DEFAULT_FEE_PERCENT = 5
export const MAX_FEE_PERCENT = 50

export type RechargeTotals = { amount: number; feePercent: number; fee: number; credit: number; gst: number; total: number }

// ₹100 at 5%: fee ₹5, credit ₹95; GST ₹18 on the ₹100 the school pays for the recharge; total ₹118.
export function rechargeTotals(amount: number, feePercent: number): RechargeTotals {
  const a = r2(amount)
  const pct = Math.min(Math.max(feePercent, 0), MAX_FEE_PERCENT)
  const fee = r2((a * pct) / 100)
  const gst = r2(a * GST_RATE)
  return { amount: a, feePercent: pct, fee, credit: r2(a - fee), gst, total: r2(a + gst) }
}

export async function getRechargeFeePercent(): Promise<number> {
  const { rows: [s] } = await pool.query<{ value: string }>(`SELECT value FROM whatsapp_settings WHERE key = 'recharge_fee_percent'`)
  return s ? Number(s.value) : DEFAULT_FEE_PERCENT
}

export type RechargeStatus = 'created' | 'paid' | 'failed' | 'expired'

export class RechargeError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

// Cashfree requires a 10-digit customer phone on every order (receipt, risk checks). The payer types it
// in the recharge dialog; we suggest their last one, else the school's profile number.
function tenDigits(raw: string | null | undefined): string | null {
  const d = (raw ?? '').replace(/\D/g, '')
  const last10 = d.length >= 10 ? d.slice(-10) : null
  return last10 && /^[6-9]\d{9}$/.test(last10) ? last10 : null
}

export async function startRecharge(input: {
  schoolId: number; amount: number; phone: string; userId: number; userName: string | null; userEmail?: string | null
}): Promise<{ orderId: string; paymentSessionId: string; mode: CashfreeMode; total: number; credit: number; fee: number }> {
  if (!isCashfreeConfigured()) throw new RechargeError('Online recharge is not set up yet. Please contact WLYL support.', 503)
  if (!(input.amount >= RECHARGE_MIN && input.amount <= RECHARGE_MAX)) {
    throw new RechargeError(`Recharge between ₹${RECHARGE_MIN} and ₹${RECHARGE_MAX.toLocaleString('en-IN')}.`)
  }
  const { rows: [school] } = await pool.query<{ name: string; phone: string | null; email: string | null }>(
    `SELECT name, phone, email FROM schools WHERE id = $1`, [input.schoolId])
  if (!school) throw new RechargeError('School not found', 404)
  const phone = /^[6-9]\d{9}$/.test(input.phone) ? input.phone : null
  if (!phone) throw new RechargeError('Enter a valid 10-digit mobile number for the payment receipt.')

  const { amount, feePercent, fee, credit, gst, total } = rechargeTotals(input.amount, await getRechargeFeePercent())
  const orderId = `wa_${input.schoolId}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
  await pool.query(
    `INSERT INTO whatsapp_recharges (school_id, order_id, recharge_amount, fee_percent, fee_amount, credit_amount, gst_amount, total_amount, payer_phone, created_by_user_id, created_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [input.schoolId, orderId, amount, feePercent, fee, credit, gst, total, phone, input.userId, input.userName])

  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
  try {
    const order = await createOrder({
      orderId,
      amount: total,
      customer: { id: `school_${input.schoolId}`, phone, email: input.userEmail || school.email, name: school.name },
      returnUrl: `${appUrl}/school-admin?tab=whatsapp&recharge_order=${orderId}`,
      // Cashfree only calls https URLs; on localhost we rely on the return-page check instead.
      notifyUrl: appUrl.startsWith('https://') ? `${appUrl}/api/payments/cashfree/webhook` : undefined,
      note: `WhatsApp recharge ₹${amount} + GST (₹${credit} credit after ${feePercent}% fee)`,
      tags: { purpose: 'whatsapp_recharge', school_id: String(input.schoolId) },
    })
    await pool.query(`UPDATE whatsapp_recharges SET cf_order_id = $2, updated_at = NOW() WHERE order_id = $1`, [orderId, order.cfOrderId])
    return { orderId, paymentSessionId: order.paymentSessionId, mode: cashfreeMode(), total, credit, fee }
  } catch (err) {
    await pool.query(
      `UPDATE whatsapp_recharges SET status = 'failed', failure_reason = $2, updated_at = NOW() WHERE order_id = $1`,
      [orderId, (err instanceof Error ? err.message : String(err)).slice(0, 300)])
    console.error('[whatsapp-recharge] create order failed', err)
    throw new RechargeError('Could not start the payment. Please try again.', 502)
  }
}

export type SettleResult = { orderId: string; schoolId: number; status: RechargeStatus; credit: number; total: number }

export async function rechargeInvoiceNumber(orderId: string): Promise<string | null> {
  const { rows: [r] } = await pool.query<{ invoice_number: string }>(
    `SELECT i.invoice_number FROM whatsapp_recharges r JOIN saas_invoices i ON i.id = r.invoice_id WHERE r.order_id = $1`, [orderId])
  return r?.invoice_number ?? null
}

// Asks Cashfree for the order's real state and, if paid, credits the wallet. Safe to call any number
// of times from anywhere (return page, webhook, wallet load): the credit is keyed by the order id.
export async function settleRecharge(orderId: string): Promise<SettleResult | null> {
  const { rows: [row] } = await pool.query<{ school_id: number; status: RechargeStatus; credit_amount: string; total_amount: string; recharge_amount: string | null; fee_amount: string; fee_percent: string; created_by_name: string | null }>(
    `SELECT school_id, status, credit_amount, total_amount, recharge_amount, fee_amount, fee_percent, created_by_name FROM whatsapp_recharges WHERE order_id = $1`, [orderId])
  if (!row) return null
  const base = { orderId, schoolId: row.school_id, credit: Number(row.credit_amount), total: Number(row.total_amount) }
  if (row.status !== 'created') return { ...base, status: row.status }

  const order = await getOrder(orderId)
  await pool.query(`UPDATE whatsapp_recharges SET last_checked_at = NOW() WHERE order_id = $1`, [orderId])

  if (order.orderStatus === 'PAID') {
    // The amount Cashfree collected must be exactly what we asked for.
    if (order.orderCurrency !== 'INR' || Math.round(order.orderAmount * 100) !== Math.round(base.total * 100)) {
      console.error(`[whatsapp-recharge] amount mismatch order=${orderId} cashfree=${order.orderAmount} ours=${base.total}`)
      await pool.query(
        `UPDATE whatsapp_recharges SET status = 'failed', failure_reason = 'amount_mismatch', updated_at = NOW() WHERE order_id = $1 AND status = 'created'`, [orderId])
      return { ...base, status: 'failed' }
    }
    const payment = await getSuccessfulPayment(orderId).catch(() => null)
    // Credit first (idempotent), then mark paid: a crash in between just credits again as a no-op.
    await addCredit({
      schoolId: row.school_id, amount: base.credit, type: 'topup',
      reference: payment ? `Cashfree ${payment.cfPaymentId}` : `Cashfree ${orderId}`,
      note: Number(row.fee_amount) > 0
        ? `Online recharge ₹${Number(row.recharge_amount ?? base.credit).toFixed(2)} − ${Number(row.fee_percent)}% fee ₹${Number(row.fee_amount).toFixed(2)} · paid ₹${base.total.toFixed(2)} incl. GST`
        : `Online recharge · paid ₹${base.total.toFixed(2)} incl. GST`,
      idempotencyKey: `recharge:${orderId}`, createdBy: row.created_by_name ?? 'school',
    })
    // Only the caller that flips the order to paid makes the invoice, so it is never made twice.
    const { rowCount: flipped } = await pool.query(
      `UPDATE whatsapp_recharges SET status = 'paid', paid_at = NOW(), cf_payment_id = $2, payment_method = $3, updated_at = NOW()
        WHERE order_id = $1 AND status = 'created'`,
      [orderId, payment?.cfPaymentId ?? null, payment?.method ?? null])
    if (flipped) await issueRechargeInvoice(orderId).catch(err => console.error('[whatsapp-recharge] invoice failed (the daily job retries)', orderId, err))
    // Messages that paused for lack of credit can go out now.
    await resumePausedCampaigns(row.school_id).catch(err => console.error('[whatsapp-recharge] resume failed', err))
    return { ...base, status: 'paid' }
  }
  if (order.orderStatus === 'EXPIRED' || order.orderStatus === 'TERMINATED') {
    await pool.query(`UPDATE whatsapp_recharges SET status = 'expired', updated_at = NOW() WHERE order_id = $1 AND status = 'created'`, [orderId])
    return { ...base, status: 'expired' }
  }
  return { ...base, status: 'created' }
}

// Catches payments whose webhook never arrived and whose payer never came back to the return page.
export async function settlePendingForSchool(schoolId: number): Promise<void> {
  if (!isCashfreeConfigured()) return
  const { rows } = await pool.query<{ order_id: string }>(
    `SELECT order_id FROM whatsapp_recharges
      WHERE school_id = $1 AND status = 'created' AND created_at > NOW() - INTERVAL '2 days'
        AND (last_checked_at IS NULL OR last_checked_at < NOW() - INTERVAL '1 minute')
      ORDER BY created_at DESC LIMIT 3`, [schoolId])
  for (const r of rows) await settleRecharge(r.order_id).catch(err => console.error('[whatsapp-recharge] settle failed', r.order_id, err))
}

// The number to suggest in the recharge dialog: the one used on this school's last recharge, else the
// school's profile number (only if it is a valid Indian mobile), else nothing.
export async function suggestedPayerPhone(schoolId: number): Promise<string | null> {
  const { rows: [last] } = await pool.query<{ payer_phone: string | null }>(
    `SELECT payer_phone FROM whatsapp_recharges WHERE school_id = $1 AND payer_phone IS NOT NULL ORDER BY id DESC LIMIT 1`, [schoolId])
  if (last?.payer_phone) return last.payer_phone
  const { rows: [s] } = await pool.query<{ phone: string | null }>(`SELECT phone FROM schools WHERE id = $1`, [schoolId])
  return tenDigits(s?.phone)
}

// The tax invoice for a paid recharge (lib/bills.ts). Safe to call again: it does nothing once the recharge
// has its invoice, so the daily job can retry any that failed.
export async function issueRechargeInvoice(orderId: string): Promise<string | null> {
  const { rows: [r] } = await pool.query<{
    school_id: number; recharge_amount: string | null; credit_amount: string; fee_amount: string; fee_percent: string
    cf_payment_id: string | null; paid_on: string | null; invoice_id: number | null; created_by_name: string | null
  }>(
    `SELECT school_id, recharge_amount, credit_amount, fee_amount, fee_percent, cf_payment_id,
            to_char((paid_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS paid_on, invoice_id, created_by_name
       FROM whatsapp_recharges WHERE order_id = $1 AND status = 'paid'`, [orderId])
  if (!r || r.invoice_id) return null
  // Claim the recharge first so two runs can't both invoice it.
  const { rowCount } = await pool.query(`UPDATE whatsapp_recharges SET invoice_id = -1 WHERE order_id = $1 AND invoice_id IS NULL`, [orderId])
  if (!rowCount) return null
  try {
    const bill = await createRechargeBill({
      schoolId: r.school_id, orderId, amount: Number(r.recharge_amount ?? r.credit_amount), credit: Number(r.credit_amount),
      fee: Number(r.fee_amount), feePercent: Number(r.fee_percent), paymentRef: r.cf_payment_id,
      paidOn: r.paid_on ?? todayIST(), createdBy: r.created_by_name ?? 'school',
    })
    await pool.query(`UPDATE whatsapp_recharges SET invoice_id = $2, updated_at = NOW() WHERE order_id = $1`, [orderId, bill.id])
    return bill.number
  } catch (err) {
    await pool.query(`UPDATE whatsapp_recharges SET invoice_id = NULL WHERE order_id = $1 AND invoice_id = -1`, [orderId])
    throw err
  }
}

// Paid recharges still without an invoice (an earlier attempt failed) — for the daily job.
export async function issueMissingRechargeInvoices(): Promise<number> {
  const { rows } = await pool.query<{ order_id: string }>(
    `SELECT order_id FROM whatsapp_recharges WHERE status = 'paid' AND invoice_id IS NULL ORDER BY id LIMIT 50`)
  let n = 0
  for (const r of rows) if (await issueRechargeInvoice(r.order_id).catch(err => { console.error('[whatsapp-recharge] invoice retry failed', r.order_id, err); return null })) n++
  return n
}
