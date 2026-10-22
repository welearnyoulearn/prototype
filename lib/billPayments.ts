// Paying a WLYL bill online through its secret pay link (/pay/<token>) — DOCS/PAYMENTS-WORKFLOW.md §1–2.
// The link carries no login (an admin can forward it to the accountant) and shows only that bill. Money
// goes to WLYL's own Cashfree account.
//
// Rules: the payment counts only when Cashfree says the order is PAID for exactly the amount we asked, in
// INR (settleBillOrder asks Cashfree; the browser and the webhook only say which order to look at). It is
// recorded once — the order flips created → paid in one UPDATE, and only that caller records it. If the
// bill was settled another way meanwhile (paid twice, a cheque recorded, the bill cancelled), the online
// payment is refunded in full to where it came from, automatically, and the refund is tracked to the end.
import { randomBytes } from 'crypto'
import pool from './db'
import { sendMail, escapeHtml } from './email'
import { cashfreeMode, createOrder, createRefund, getOrder, getRefund, getSuccessfulPayment, isCashfreeConfigured, lastPaymentAttempt, type CashfreeMode } from './cashfree'
import { BillError, getBill, payNote, recordPayment, todayIST } from './bills'
import { GSTIN_RE, INDIAN_STATES, PIN_RE, gstinProblem } from './gst'
import { invoiceUrl, isPayToken, payUrl } from './payLink'
import { legalInfo, legalVersion } from './legalInfo'

const paise = (n: number) => Math.round(n * 100)
const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Starting a payment more often than this for one bill is refused (a leaked link can't be used to spam Cashfree).
const MAX_ORDERS_PER_HOUR = 10
export const BILL_ORDER_ID = /^pl_\d+_[a-z0-9]+_[a-f0-9]{6}$/

export class PayError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

// WLYL's bank account for schools that pay by NEFT/RTGS, or when online payment is unavailable (A10).
export function bankDetails(): { name: string; account: string; ifsc: string; bank: string } | null {
  const account = process.env.BILLING_BANK_ACCOUNT?.trim()
  const ifsc = process.env.BILLING_BANK_IFSC?.trim()
  if (!account || !ifsc) return null
  return { name: process.env.BILLING_LEGAL_NAME?.trim() || 'WeLearnYouLearn', account, ifsc, bank: process.env.BILLING_BANK_NAME?.trim() || '' }
}

export type PublicBill = {
  number: string | null
  schoolName: string
  title: string
  billDate: string
  dueDate: string
  lines: { description: string; amount: number }[]
  subtotal: number
  gst: number
  total: number
  paid: number
  left: number
  state: 'due' | 'paid' | 'cancelled' | 'expired_offer'
  note: string            // what happens if it is not paid (payNote)
  onlineReady: boolean    // Cashfree configured
  bank: ReturnType<typeof bankDetails>
  supportEmail: string
  isRequest: boolean      // payment request: the tax invoice is issued once paid
  invoiceUrl: string | null
  gstLines: { label: string; amount: number }[]
  billTo: { name: string; address: string; stateCode: string | null; gstin: string | null }
  // A payment request's billing details can still be corrected on the pay page (the tax invoice is issued
  // only after payment). The current values, to pre-fill the form:
  billing: { legalName: string; address: string; city: string; stateCode: string | null; pin: string; gstin: string } | null
  termsAccepted: boolean  // this school accepted the current terms already (then no tick box)
}

export type PayConsent = {
  acceptedBy: string; accept: boolean; ip: string | null
  billing?: { legalName: string; address: string; city: string; stateCode: string; pin: string; gstin: string }
}

type TokenBill = {
  id: number; school_id: number; school_name: string; invoice_number: string; notes: string | null
  invoice_date: string; due_date: string; subtotal: number; gst: number; total: number; paid: number
  cancelled: boolean; requires_payment: boolean; lock_from: string | null; on_paid: { planName: string; endDate: string } | null; on_paid_applied: boolean
  is_request: boolean; pay_token: string
}

async function billByToken(token: string): Promise<TokenBill | null> {
  if (!isPayToken(token)) return null
  const { rows: [b] } = await pool.query<TokenBill>(
    `SELECT i.id, i.school_id, s.name AS school_name, i.invoice_number, i.notes,
            to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date, to_char(i.due_date, 'YYYY-MM-DD') AS due_date,
            i.subtotal::float8 AS subtotal, i.gst_amount::float8 AS gst, i.total_amount::float8 AS total, i.paid_amount::float8 AS paid,
            i.cancelled_at IS NOT NULL AS cancelled, i.requires_payment, to_char(i.lock_from, 'YYYY-MM-DD') AS lock_from,
            i.on_paid, i.on_paid_applied_at IS NOT NULL AS on_paid_applied, i.is_request, i.pay_token
       FROM saas_invoices i JOIN schools s ON s.id = i.school_id
      WHERE i.pay_token = $1 AND i.kind IN ('plan', 'usage')`, [token])
  return b ?? null
}

const leftOf = (b: { total: number; paid: number }) => Math.max(paise(b.total) - paise(b.paid), 0) / 100
// An upgrade bill whose term has already ended can no longer switch anything on, so it is not payable online.
const offerExpired = (b: TokenBill) => !!b.on_paid && !b.on_paid_applied && b.on_paid.endDate < todayIST()

function stateOf(b: TokenBill): PublicBill['state'] {
  if (b.cancelled) return 'cancelled'
  if (leftOf(b) <= 0) return 'paid'
  if (offerExpired(b)) return 'expired_offer'
  return 'due'
}

// What the pay page shows: the bill and the school's name — nothing else about the school.
export async function publicBill(token: string): Promise<PublicBill | null> {
  const b = await billByToken(token)
  if (!b) return null
  const { rows: lines } = await pool.query<{ description: string; amount: number }>(
    `SELECT description, amount::float8 AS amount FROM saas_invoice_items WHERE invoice_id = $1 ORDER BY id`, [b.id])
  const state = stateOf(b)
  const full = await getBill(b.id)
  const { rows: [sc] } = await pool.query<{ legal_name: string | null; address: string | null; city: string | null; state_code: string | null; pin: string | null; gstin: string | null }>(
    `SELECT legal_name, address, city, state_code, pin, gstin FROM schools WHERE id = $1`, [b.school_id])
  return {
    gstLines: full.gstLines, billTo: full.billTo, termsAccepted: await termsAccepted(b.school_id),
    billing: b.is_request && state === 'due' ? {
      legalName: sc?.legal_name ?? b.school_name, address: sc?.address ?? '', city: sc?.city ?? '', stateCode: sc?.state_code ?? null,
      pin: sc?.pin ?? '', gstin: sc?.gstin ?? '',
    } : null,
    number: b.invoice_number, schoolName: b.school_name, title: b.notes ?? 'Bill', billDate: b.invoice_date, dueDate: b.due_date,
    lines, subtotal: b.subtotal, gst: b.gst, total: b.total, paid: b.paid, left: state === 'cancelled' ? 0 : leftOf(b), state,
    note: state === 'due' ? payNote({
      requiresPayment: b.requires_payment && !b.cancelled, lockFrom: b.lock_from, billDate: b.invoice_date,
      pendingChange: b.on_paid?.planName ?? null, pendingChangeApplied: b.on_paid_applied,
    }) : '',
    onlineReady: isCashfreeConfigured(), bank: bankDetails(), supportEmail: legalInfo().email,
    isRequest: b.is_request, invoiceUrl: state === 'cancelled' || paise(b.total) <= 0 ? null : invoiceUrl(b.pay_token),
  }
}

async function termsAccepted(schoolId: number): Promise<boolean> {
  const { rows: [t] } = await pool.query(`SELECT 1 FROM terms_acceptances WHERE school_id = $1 AND versions->>'terms' = $2 LIMIT 1`, [schoolId, legalVersion()])
  return !!t
}

// Before the payment starts: the school's acceptance of the terms (required until it has accepted the
// current version) and, for a payment request, its corrected billing details for the tax invoice.
async function recordConsent(b: TokenBill, phone: string, consent: PayConsent): Promise<void> {
  if (consent.billing && b.is_request) {
    const g = consent.billing
    if (g.legalName.trim().length < 3) throw new PayError('Enter the legal name for the invoice.')
    if (g.address.trim().length < 5 || g.city.trim().length < 2) throw new PayError('Enter the billing address and city.')
    if (!INDIAN_STATES.some(s => s.code === g.stateCode)) throw new PayError('Choose the state.')
    if (!PIN_RE.test(g.pin.trim())) throw new PayError('PIN code must be 6 digits.')
    const gstin = g.gstin.trim().toUpperCase()
    if (gstin && (!GSTIN_RE.test(gstin) || gstinProblem(gstin, g.stateCode))) throw new PayError(gstinProblem(gstin, g.stateCode) || 'Check the GSTIN.')
    await pool.query(
      `UPDATE schools SET legal_name = $2, address = $3, city = $4, state_code = $5, pin = $6, gstin = $7 WHERE id = $1`,
      [b.school_id, g.legalName.trim(), g.address.trim(), g.city.trim(), g.stateCode, g.pin.trim(), gstin || null])
    await pool.query(
      `UPDATE saas_invoices i SET bill_to_name = s.legal_name, bill_to_address = concat_ws(', ', NULLIF(s.address, ''), NULLIF(s.city, ''), NULLIF(s.pin, '')),
              bill_to_state_code = s.state_code, bill_to_gstin = s.gstin
         FROM schools s WHERE i.id = $1 AND s.id = i.school_id AND i.is_request`, [b.id])
  }
  if (await termsAccepted(b.school_id)) return
  if (!consent.accept) throw new PayError('Please accept the Terms, Refund Policy and Privacy Policy to continue.')
  if (consent.acceptedBy.trim().length < 2) throw new PayError('Enter your name.')
  const v = legalVersion()
  await pool.query(
    `INSERT INTO terms_acceptances (school_id, invoice_id, accepted_by_name, accepted_by_mobile, ip, versions) VALUES ($1,$2,$3,$4,$5,$6)`,
    [b.school_id, b.id, consent.acceptedBy.trim().slice(0, 120), phone, consent.ip?.slice(0, 64) ?? null,
     JSON.stringify({ terms: v, refund: v, privacy: v })])
}

export async function startBillPayment(token: string, phone: string, consent: PayConsent = { acceptedBy: '', accept: false, ip: null }): Promise<{ orderId: string; paymentSessionId: string; mode: CashfreeMode; amount: number }> {
  const b = await billByToken(token)
  if (!b) throw new PayError('This payment link is not valid.', 404)
  const state = stateOf(b)
  if (state === 'cancelled') throw new PayError('This bill was cancelled, so it can’t be paid. Please contact WLYL support.', 409)
  if (state === 'paid') throw new PayError('This bill is already paid. Thank you!', 409)
  if (state === 'expired_offer') throw new PayError('The plan period this bill was for has ended. Please contact WLYL support.', 409)
  if (!isCashfreeConfigured()) throw new PayError('Online payment is not available right now. Please pay by bank transfer or contact WLYL support.', 503)
  if (!/^[6-9]\d{9}$/.test(phone)) throw new PayError('Enter a valid 10-digit mobile number for the payment receipt.')
  const { rows: [recent] } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM bill_payment_orders WHERE invoice_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [b.id])
  if (recent.n >= MAX_ORDERS_PER_HOUR) throw new PayError('Too many payment attempts for this bill. Please wait an hour or contact WLYL support.', 429)
  await recordConsent(b, phone, consent)

  const left = leftOf(b)
  const orderId = `pl_${b.id}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
  await pool.query(
    `INSERT INTO bill_payment_orders (order_id, invoice_id, school_id, amount, payer_phone) VALUES ($1,$2,$3,$4,$5)`,
    [orderId, b.id, b.school_id, left, phone])
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
  try {
    const order = await createOrder({
      orderId, amount: left,
      customer: { id: `school_${b.school_id}`, phone, name: b.school_name },
      returnUrl: `${payUrl(token)}?order=${orderId}`,
      notifyUrl: appUrl.startsWith('https://') ? `${appUrl}/api/payments/cashfree/webhook` : undefined,
      note: `${b.invoice_number} · ${b.notes ?? 'WLYL bill'}`.slice(0, 200),
      tags: { purpose: 'bill', invoice_id: String(b.id), school_id: String(b.school_id) },
    })
    await pool.query(`UPDATE bill_payment_orders SET cf_order_id = $2, updated_at = NOW() WHERE order_id = $1`, [orderId, order.cfOrderId])
    return { orderId, paymentSessionId: order.paymentSessionId, mode: cashfreeMode(), amount: left }
  } catch (err) {
    await pool.query(`UPDATE bill_payment_orders SET status = 'failed', failure_reason = $2, updated_at = NOW() WHERE order_id = $1`,
      [orderId, (err instanceof Error ? err.message : String(err)).slice(0, 300)])
    console.error('[bill-payment] create order failed', err)
    throw new PayError('Could not start the payment. Please try again, or pay by bank transfer.', 502)
  }
}

export type BillOrderStatus = 'created' | 'paid' | 'failed' | 'expired'
// attempt (open orders only): 'none' / 'failed' = not completed, the payer can try again; 'pending' = wait.
export type BillOrderResult = { status: BillOrderStatus; refunded: boolean; attempt?: 'none' | 'failed' | 'pending' }

// Asks Cashfree for the order's real state; if paid, records it on the bill (once). Safe from the return
// page, the webhook and the daily job, in any order and any number of times.
export async function settleBillOrder(orderId: string): Promise<BillOrderResult | null> {
  const { rows: [o] } = await pool.query<{ invoice_id: number; amount: string; status: BillOrderStatus; refund_id: string | null }>(
    `SELECT invoice_id, amount, status, refund_id FROM bill_payment_orders WHERE order_id = $1`, [orderId])
  if (!o) return null
  if (o.status !== 'created') return { status: o.status, refunded: !!o.refund_id }
  const order = await getOrder(orderId)
  await pool.query(`UPDATE bill_payment_orders SET last_checked_at = NOW() WHERE order_id = $1`, [orderId])
  const amount = Number(o.amount)

  if (order.orderStatus === 'PAID') {
    if (order.orderCurrency !== 'INR' || paise(order.orderAmount) !== paise(amount)) {
      // Should never happen (A11). Not recorded; Platform Admin sees it on the bill.
      console.error(`[bill-payment] AMOUNT MISMATCH order=${orderId} cashfree=${order.orderAmount} ${order.orderCurrency} ours=${amount}`)
      await pool.query(`UPDATE bill_payment_orders SET status = 'failed', failure_reason = 'Amount mismatch — check in Cashfree', updated_at = NOW() WHERE order_id = $1 AND status = 'created'`, [orderId])
      return { status: 'failed', refunded: false }
    }
    const payment = await getSuccessfulPayment(orderId).catch(() => null)
    const { rowCount } = await pool.query(
      `UPDATE bill_payment_orders SET status = 'paid', paid_at = NOW(), cf_payment_id = $2, payment_method = $3, updated_at = NOW()
        WHERE order_id = $1 AND status = 'created'`, [orderId, payment?.cfPaymentId ?? null, payment?.method ?? null])
    if (!rowCount) {
      const { rows: [now] } = await pool.query<{ refund_id: string | null }>(`SELECT refund_id FROM bill_payment_orders WHERE order_id = $1`, [orderId])
      return { status: 'paid', refunded: !!now?.refund_id }
    }
    try {
      await recordPayment(o.invoice_id, { amount, paidOn: todayIST(), method: 'cashfree', reference: `Cashfree ${payment?.cfPaymentId ?? orderId}` }, 'Cashfree (automatic)')
      await emailPaymentReceived(o.invoice_id, amount, payment?.cfPaymentId ?? orderId).catch(err => console.error('[bill-payment] email failed', err))
      return { status: 'paid', refunded: false }
    } catch (err) {
      if (!(err instanceof BillError)) throw err
      // Already settled another way (A4, A5) or cancelled: give the money back in full.
      await refundOrder(orderId, amount, err.message)
      return { status: 'paid', refunded: true }
    }
  }
  if (order.orderStatus === 'EXPIRED' || order.orderStatus === 'TERMINATED') {
    await pool.query(`UPDATE bill_payment_orders SET status = 'expired', updated_at = NOW() WHERE order_id = $1 AND status = 'created'`, [orderId])
    return { status: 'expired', refunded: false }
  }
  // Still open at Cashfree: did the payer close the checkout, or is the bank still answering?
  const attempt = await lastPaymentAttempt(orderId).catch(() => 'pending' as const)
  return { status: 'created', refunded: false, attempt }
}

async function refundOrder(orderId: string, amount: number, why: string): Promise<void> {
  const refundId = `brf_${orderId}`.slice(0, 40)
  await pool.query(
    `UPDATE bill_payment_orders SET refund_id = $2, refund_status = 'pending', failure_reason = $3, updated_at = NOW() WHERE order_id = $1`,
    [orderId, refundId, `Refunded automatically: ${why}`.slice(0, 300)])
  let status: 'pending' | 'success' | 'failed'
  try {
    // Only the Cashfree call decides "failed": a refund it accepted must never be flagged for a manual
    // refund (that would pay the school back twice). The same refund id makes a retry a no-op at Cashfree.
    status = (await createRefund(orderId, { refundId, amount, note: 'WLYL bill already paid — automatic refund' })).status
  } catch (err) {
    // A12: shown to Platform Admin as "refund manually"; the daily job does not retry a refund Cashfree refused.
    console.error('[bill-payment] AUTO-REFUND FAILED — refund manually in Cashfree', orderId, err)
    await pool.query(`UPDATE bill_payment_orders SET refund_status = 'failed', failure_reason = $2 WHERE order_id = $1`,
      [orderId, `Automatic refund FAILED — refund ${inr(amount)} manually in Cashfree (${why})`.slice(0, 300)])
    return
  }
  // 'pending' stays pending until the webhook or the daily job reads the result (settleBillRefund).
  await pool.query(
    `UPDATE bill_payment_orders SET refund_status = $2::varchar, refunded_at = CASE WHEN $2::varchar = 'success' THEN NOW() ELSE refunded_at END WHERE order_id = $1`,
    [orderId, status])
}

// Refund result (webhook or daily job): asks Cashfree, never trusts the payload.
export async function settleBillRefund(refundId: string): Promise<void> {
  const { rows: [o] } = await pool.query<{ order_id: string; amount: string }>(
    `SELECT order_id, amount FROM bill_payment_orders WHERE refund_id = $1 AND refund_status = 'pending'`, [refundId])
  if (!o) return
  const r = await getRefund(o.order_id, refundId)
  if (r.status === 'pending') return
  await pool.query(
    `UPDATE bill_payment_orders SET refund_status = $2::varchar, refunded_at = CASE WHEN $2::varchar = 'success' THEN NOW() ELSE refunded_at END,
            failure_reason = CASE WHEN $2::varchar = 'failed' THEN $3 ELSE failure_reason END, updated_at = NOW()
      WHERE refund_id = $1 AND refund_status = 'pending'`,
    [refundId, r.status, `Automatic refund FAILED at the bank — refund ${inr(Number(o.amount))} manually in Cashfree`])
}

// Daily: payments whose webhook never came, and refunds still in progress.
export async function settlePendingBillOrders(): Promise<{ paid: number; refundsChecked: number }> {
  if (!isCashfreeConfigured()) return { paid: 0, refundsChecked: 0 }
  const { rows } = await pool.query<{ order_id: string }>(
    `SELECT order_id FROM bill_payment_orders WHERE status = 'created' AND created_at > NOW() - INTERVAL '3 days' ORDER BY id LIMIT 50`)
  let paid = 0
  for (const r of rows) {
    const out = await settleBillOrder(r.order_id).catch(err => { console.error('[bill-payment] settle failed', r.order_id, err); return null })
    if (out?.status === 'paid' && !out.refunded) paid++
  }
  const { rows: refunds } = await pool.query<{ refund_id: string }>(
    `SELECT refund_id FROM bill_payment_orders WHERE refund_status = 'pending' AND updated_at > NOW() - INTERVAL '30 days' ORDER BY id LIMIT 50`)
  for (const r of refunds) await settleBillRefund(r.refund_id).catch(err => console.error('[bill-payment] refund check failed', r.refund_id, err))
  return { paid, refundsChecked: refunds.length }
}

async function emailPaymentReceived(invoiceId: number, amount: number, ref: string): Promise<void> {
  const { rows: [b] } = await pool.query<{ school_id: number; school_name: string; invoice_number: string; notes: string | null; kind: string; paid_in_full: boolean; issued: boolean }>(
    `SELECT i.school_id, s.name AS school_name, i.invoice_number, i.notes, i.kind, i.paid_amount >= i.total_amount AS paid_in_full,
            i.invoice_issued_at IS NOT NULL AS issued
       FROM saas_invoices i JOIN schools s ON s.id = i.school_id WHERE i.id = $1`, [invoiceId])
  // A paid payment request already sent its own "plan active" message with the invoice (lib/planOnboarding.ts).
  if (!b || b.issued) return
  const { rows: to } = await pool.query<{ email: string }>(
    `SELECT DISTINCT email FROM users WHERE school_id = $1 AND role IN ('school_admin', 'principal')
       AND COALESCE(status, 'active') = 'active' AND email IS NOT NULL AND email <> ''`, [b.school_id])
  const html = `<p>Thank you — we received <strong>${inr(amount)}</strong> for bill <strong>${escapeHtml(b.invoice_number)}</strong> (${escapeHtml(b.notes ?? 'WLYL bill')}).</p>
<p>Payment reference: ${escapeHtml(ref)}.${b.kind === 'plan' && b.paid_in_full ? ' Your plan is active.' : ''}</p>
<p>The bill and this payment are in Settings → Plan &amp; billing → Bills in your school admin dashboard.</p>`
  for (const { email } of to) {
    await sendMail(email, `${b.school_name}: payment received for ${b.invoice_number}`, html, { schoolId: b.school_id, source: 'billing.paid' })
      .catch(err => console.error('[bill-payment] email failed', err))
  }
}
