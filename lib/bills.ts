// Usage, plan and WhatsApp-recharge bills, payments, adjustments and reminders (#358).
// Bills are created automatically (runMonthlyBills from the cron, createPlanBill from plan terms);
// a closed bill never changes: corrections are billing_adjustments that land on the next usage bill.
import type { PoolClient } from 'pg'
import pool from './db'
import { sendMail, escapeHtml } from './email'
import { computeCharge, getEffectivePrice, getMonthUsage, monthBoundsIST, nextMonth } from './usage'
import type { Bill, BillAction, BillLine, BillOnlinePayment, BillPayment, BillStatus } from './billingTypes'
import { newPayToken, payUrl, invoiceUrl } from './payLink'
import { gstLines, gstSplit, stateName } from './gst'

// WLYL's GST state: the first 2 digits of BILLING_GSTIN (or BILLING_STATE_CODE before registration).
export const sellerStateCode = () => process.env.BILLING_GSTIN?.trim().slice(0, 2) || process.env.BILLING_STATE_CODE?.trim() || null
// The invoice's "bill to" comes from the school's details at this moment and is kept on the invoice, so a
// later edit never changes an issued invoice (DOCS/SCHOOL-ONBOARDING.md §3).
const SNAPSHOT_BILL_TO = `UPDATE saas_invoices i SET bill_to_name = COALESCE(NULLIF(s.legal_name, ''), s.name),
    bill_to_address = concat_ws(', ', NULLIF(s.address, ''), NULLIF(s.city, ''), NULLIF(s.pin, '')),
    bill_to_state_code = s.state_code, bill_to_gstin = s.gstin
  FROM schools s WHERE i.id = $1 AND s.id = i.school_id`

const DUE_DAYS = 15
const REMINDER_DAYS = 7
// A renewal not paid by the end of the old term: 7 days of warning banner, then locked (PAYMENTS-WORKFLOW.md D1).
export const RENEWAL_GRACE_DAYS = 7

// When a full-term plan bill must be paid (DOCS/PAYMENTS-WORKFLOW.md §2.2):
//   new school, or a plan restarted after it ended → pay first: locked from today;
//   renewal → works until the old end date, then 7 days of banner, then locked;
//   a running school billed for the first time → 7 days after the due date.
// serviceFrom = the first day the bill pays for.
export function payFirstWindow(input: { started: boolean; renew: boolean; oldEnd: string | null; today: string }): { serviceFrom: string; lockFrom: string } {
  const { started, renew, oldEnd, today } = input
  if (started) return { serviceFrom: today, lockFrom: today }
  if (renew) {
    const serviceFrom = oldEnd && oldEnd >= today ? addDays(oldEnd, 1) : today
    const lock = oldEnd ? addDays(oldEnd, 1 + RENEWAL_GRACE_DAYS) : addDays(today, RENEWAL_GRACE_DAYS)
    return { serviceFrom, lockFrom: lock > today ? lock : today }
  }
  return { serviceFrom: today, lockFrom: addDays(today, DUE_DAYS + RENEWAL_GRACE_DAYS) }
}

// Thrown for a request the caller got wrong (bad amount, unknown bill); routes map it to its status.
export class BillError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
const paise = (n: number) => Math.round(n * 100)
const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dateLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function billStatus(total: number, paid: number, dueDate: string, today = todayIST(), cancelled = false): BillStatus {
  if (cancelled) return 'cancelled'
  if (paise(total) === 0) return 'no_charge'
  if (paise(paid) >= paise(total)) return 'paid'
  if (today > dueDate) return 'overdue'
  if (paise(paid) > 0) return 'part_paid'
  return 'due'
}

export function gstFor(subtotal: number): number {
  return Math.round(paise(subtotal) * 18 / 100) / 100
}

// ── Reading ─────────────────────────────────────────────────────────────────

type InvoiceRow = {
  id: number; invoice_number: string; school_id: number; school_name: string; kind: 'usage' | 'plan' | 'recharge'; notes: string | null
  bill_month: string | null; invoice_date: string; due_date: string; subtotal: number; gst: number; total: number; paid: number
  pay_token: string | null; requires_payment: boolean; lock_from: string | null; on_paid: PlanChange | null
  on_paid_applied: boolean; cancelled: boolean; cancel_reason: string | null; is_request: boolean
  bill_to_name: string | null; bill_to_address: string | null; bill_to_state_code: string | null; bill_to_gstin: string | null
}

// A plan change billed before it is switched on (a mid-term upgrade): applied by applyPaidPlanChange once
// the bill is paid in full — whichever way it is paid. DOCS/PAYMENTS-WORKFLOW.md D2.
export type PlanChange = {
  tier: string; planName: string; startDate: string; endDate: string; billingPeriod: 'monthly' | 'yearly'
  listPrice: number; agreedPrice: number; discountReason: string | null; createdBy: string
}

async function loadBills(where: string, params: unknown[], db: PoolClient | typeof pool = pool): Promise<Bill[]> {
  const { rows } = await db.query<InvoiceRow>(
    `SELECT i.id, i.invoice_number, i.school_id, s.name AS school_name, i.kind, i.notes,
            to_char(i.bill_month, 'YYYY-MM') AS bill_month, to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date,
            to_char(i.due_date, 'YYYY-MM-DD') AS due_date, i.subtotal::float8 AS subtotal, i.gst_amount::float8 AS gst,
            i.total_amount::float8 AS total, i.paid_amount::float8 AS paid, i.pay_token, i.requires_payment,
            to_char(i.lock_from, 'YYYY-MM-DD') AS lock_from, i.on_paid, i.on_paid_applied_at IS NOT NULL AS on_paid_applied,
            i.cancelled_at IS NOT NULL AS cancelled, i.cancel_reason, i.is_request,
            COALESCE(i.bill_to_name, NULLIF(s.legal_name, ''), s.name) AS bill_to_name,
            COALESCE(i.bill_to_address, concat_ws(', ', NULLIF(s.address, ''), NULLIF(s.city, ''), NULLIF(s.pin, ''))) AS bill_to_address,
            COALESCE(i.bill_to_state_code, s.state_code) AS bill_to_state_code, COALESCE(i.bill_to_gstin, s.gstin) AS bill_to_gstin
     FROM saas_invoices i JOIN schools s ON s.id = i.school_id
     WHERE i.kind IN ('usage', 'plan', 'recharge') AND (${where})
     ORDER BY i.invoice_date DESC, s.name, i.id`,
    params,
  )
  if (!rows.length) return []
  const ids = rows.map(r => r.id)
  const [items, payments, online] = await Promise.all([
    db.query<BillLine & { invoiceId: number }>(
      `SELECT id, invoice_id AS "invoiceId", item_type AS type, meter_key AS "meterKey", description,
              quantity::float8 AS quantity, unit_rate::float8 AS "unitRate", amount::float8 AS amount
       FROM saas_invoice_items WHERE invoice_id = ANY($1) ORDER BY id`, [ids]),
    db.query<BillPayment & { invoiceId: number }>(
      `SELECT id, invoice_id AS "invoiceId", amount::float8 AS amount, payment_mode AS method, transaction_ref AS reference,
              to_char(payment_date, 'YYYY-MM-DD') AS "paidOn", recorded_by AS "recordedBy"
       FROM saas_payments WHERE invoice_id = ANY($1) ORDER BY payment_date, id`, [ids]),
    db.query<BillOnlinePayment & { invoiceId: number }>(
      `SELECT invoice_id AS "invoiceId", order_id AS "orderId", amount::float8 AS amount, status, payment_method AS method,
              created_at AS "createdAt", paid_at AS "paidAt", failure_reason AS note, refund_status AS refund
       FROM bill_payment_orders WHERE invoice_id = ANY($1) ORDER BY id`, [ids]),
  ])
  return rows.map(r => ({
    id: r.id,
    number: paise(r.total) > 0 ? r.invoice_number : null,
    schoolId: r.school_id,
    schoolName: r.school_name,
    kind: r.kind,
    title: r.kind === 'usage' && r.bill_month ? `${monthName(r.bill_month)} usage` : r.notes ?? 'Plan',
    billMonth: r.bill_month,
    billDate: r.invoice_date,
    dueDate: r.due_date,
    subtotal: r.subtotal,
    gst: r.gst,
    total: r.total,
    paid: r.paid,
    status: billStatus(r.total, r.paid, r.due_date, todayIST(), r.cancelled),
    lines: items.rows.filter(i => i.invoiceId === r.id).map(l => ({ id: l.id, type: l.type, meterKey: l.meterKey, description: l.description, quantity: l.quantity, unitRate: l.unitRate, amount: l.amount })),
    payments: payments.rows.filter(p => p.invoiceId === r.id).map(p => ({ id: p.id, amount: p.amount, method: p.method, reference: p.reference, paidOn: p.paidOn, recordedBy: p.recordedBy })),
    payUrl: r.pay_token && !r.cancelled && paise(r.total) > paise(r.paid) ? payUrl(r.pay_token) : null,
    requiresPayment: r.requires_payment && !r.cancelled,
    lockFrom: r.requires_payment && !r.cancelled ? r.lock_from : null,
    pendingChange: r.on_paid ? r.on_paid.planName : null,
    pendingChangeApplied: r.on_paid_applied,
    cancelledReason: r.cancelled ? r.cancel_reason : null,
    billTo: { name: r.bill_to_name ?? r.school_name, address: r.bill_to_address ?? '', stateCode: r.bill_to_state_code, gstin: r.bill_to_gstin },
    gstLines: gstLines(gstSplit(r.gst, r.bill_to_state_code, sellerStateCode())),
    isRequest: r.is_request,
    invoiceUrl: r.pay_token && !r.cancelled && paise(r.total) > 0 ? invoiceUrl(r.pay_token) : null,
    onlinePayments: online.rows.filter(o => o.invoiceId === r.id).map(o => ({
      orderId: o.orderId, amount: o.amount, status: o.status, method: o.method,
      createdAt: new Date(o.createdAt).toISOString(), paidAt: o.paidAt ? new Date(o.paidAt).toISOString() : null, note: o.note, refund: o.refund,
    })),
  }))
}

export async function getBill(billId: number, db: PoolClient | typeof pool = pool): Promise<Bill> {
  const [bill] = await loadBills('i.id = $1', [billId], db)
  if (!bill) throw new BillError('Bill not found', 404)
  return bill
}

// For a month: bills dated in that month plus every unpaid older bill.
export async function getBills(filter: { schoolId?: number; month?: string }): Promise<Bill[]> {
  const conds: string[] = []
  const params: unknown[] = []
  if (filter.schoolId != null) { params.push(filter.schoolId); conds.push(`i.school_id = $${params.length}`) }
  if (filter.month) {
    const { start, end } = monthBoundsIST(filter.month)
    params.push(start, end)
    conds.push(`((i.invoice_date >= $${params.length - 1}::date AND i.invoice_date < $${params.length}::date)
      OR (i.invoice_date < $${params.length - 1}::date AND i.paid_amount < i.total_amount))`)
  }
  return loadBills(conds.join(' AND ') || 'TRUE', params)
}

// ── Email ───────────────────────────────────────────────────────────────────

// mode: 'bill' (new bill), 'reminder' (overdue), or a custom subject + opening line (pay-first reminders).
async function emailBill(bill: Bill, mode: 'bill' | 'reminder' | { subject: string; intro: string; source: string } = 'bill'): Promise<number> {
  const reminder = mode === 'reminder'
  const custom = typeof mode === 'object' ? mode : null
  const { rows: recipients } = await pool.query<{ email: string }>(
    `SELECT DISTINCT lower(email) AS email FROM users
     WHERE school_id = $1 AND role IN ('school_admin', 'principal')
       AND COALESCE(status, 'active') = 'active' AND email IS NOT NULL AND email <> ''
     UNION
     -- The school's accountant (onboarding contact) pays the bills, so gets them too.
     SELECT lower(email) FROM school_contacts WHERE school_id = $1 AND role = 'accountant' AND email IS NOT NULL AND email <> ''`,
    [bill.schoolId],
  )
  if (!recipients.length || !process.env.RESEND_API_KEY) return 0 // sendMail skips silently without a key: don't mark it sent
  const left = Math.round((bill.total - bill.paid) * 100) / 100
  const row = (label: string, amount: string, bold = false) =>
    `<tr><td style="padding:4px 12px 4px 0${bold ? ';font-weight:600' : ''}">${label}</td><td style="padding:4px 0;text-align:right${bold ? ';font-weight:600' : ''}">${amount}</td></tr>`
  const gstin = process.env.BILLING_GSTIN
  const from = gstin
    ? [process.env.BILLING_LEGAL_NAME, process.env.BILLING_ADDRESS, `GSTIN ${gstin}`, process.env.BILLING_SAC && `SAC ${process.env.BILLING_SAC}`]
        .filter(Boolean).map(s => escapeHtml(String(s))).join('<br>')
    : 'GST details pending'
  const receipt = bill.kind === 'recharge'
  const subject = custom ? custom.subject : reminder
    ? `Reminder: ${bill.title} bill ${bill.number} is overdue`
    : receipt ? `${bill.schoolName}: payment received — invoice ${bill.number}`
    : bill.isRequest ? `${bill.schoolName}: please pay ${inr(left)} to activate your WLYL plan (${bill.number})`
    : `${bill.schoolName}: ${bill.title} bill ${bill.number}`
  const html = `<p>${custom ? escapeHtml(custom.intro) : reminder ? `This bill was due on ${dateLabel(bill.dueDate)} and ${inr(left)} is still unpaid.` : receipt ? `Thank you — we received your payment. This is the tax invoice for <strong>${escapeHtml(bill.title)}</strong>.` : bill.isRequest ? `Welcome to WeLearnYouLearn! Your <strong>${escapeHtml(bill.title)}</strong> is ready. Please pay it to activate your account — your login details follow as soon as it is paid.`
  : `Your bill for <strong>${escapeHtml(bill.title)}</strong> is ready.`}</p>
<p>${bill.isRequest ? 'Payment request' : 'Bill'} ${escapeHtml(bill.number ?? '')} · dated ${dateLabel(bill.billDate)} · due ${dateLabel(bill.dueDate)}${bill.isRequest ? ' · the tax invoice is issued once it is paid' : ''}</p>
<table style="border-collapse:collapse;font-size:14px">
${bill.lines.map(l => row(escapeHtml(l.description), inr(l.amount))).join('\n')}
${row('Subtotal', inr(bill.subtotal))}
${bill.gstLines.map(g => row(g.label, inr(g.amount))).join('\n')}
${row('Total', inr(bill.total), true)}
${bill.paid > 0 ? row('Received', inr(bill.paid)) + row('Left to pay', inr(left), true) : ''}
</table>
${bill.payUrl && !receipt ? `<p><a href="${escapeHtml(bill.payUrl)}" style="display:inline-block;padding:10px 18px;background:#245b46;color:#fff;border-radius:8px;text-decoration:none">Pay ${inr(left)} online</a></p>
<p style="font-size:13px;color:#4b5563">${escapeHtml(payNote(bill))} UPI, cards and net banking are accepted. Anyone you forward this link to can pay it.</p>` : ''}
<p>See Plan &amp; Billing in your school admin dashboard for details.</p>
<p style="font-size:12px;color:#6b7280">Bill to: ${escapeHtml(bill.billTo.name)}${bill.billTo.address ? `, ${escapeHtml(bill.billTo.address)}` : ''}${bill.billTo.gstin ? ` · GSTIN ${escapeHtml(bill.billTo.gstin)}` : ''}${bill.billTo.stateCode ? ` · Place of supply: ${escapeHtml(stateName(bill.billTo.stateCode) ?? '')} (${bill.billTo.stateCode})` : ''}</p>
<p style="font-size:12px;color:#6b7280">${from}</p>`
  let sent = 0
  for (const { email } of recipients) {
    await sendMail(email, subject, html, { schoolId: bill.schoolId, source: custom ? custom.source : reminder ? 'billing.reminder' : 'billing.bill' })
      .then(() => { sent++ })
      .catch(err => console.error('[bills] email failed', bill.id, err))
  }
  return sent
}

// What happens if the bill is not paid, in one sentence (bill email, pay page and reminders).
export function payNote(bill: Pick<Bill, 'requiresPayment' | 'lockFrom' | 'billDate' | 'pendingChange' | 'pendingChangeApplied'>): string {
  if (bill.pendingChange && !bill.pendingChangeApplied) return `${bill.pendingChange} switches on as soon as this bill is paid. Your current plan keeps working until then.`
  if (!bill.requiresPayment || !bill.lockFrom) return ''
  if (bill.lockFrom <= bill.billDate) return 'Your plan becomes active as soon as this bill is paid.'
  return `Please pay before ${dateLabel(bill.lockFrom)} to keep using WLYL without interruption. If it is still unpaid then, access is paused until it is paid.`
}

export async function emailPayReminder(billId: number, subject: string, intro: string): Promise<number> {
  return emailBill(await getBill(billId), { subject, intro, source: 'billing.pay_reminder' })
}

async function sendAndStamp(billId: number): Promise<void> {
  const bill = await getBill(billId)
  if (paise(bill.total) === 0) return // ₹0 bills are never emailed
  if (await emailBill(bill)) await pool.query(`UPDATE saas_invoices SET sent_at = NOW() WHERE id = $1`, [billId])
}

// ── Creating bills ──────────────────────────────────────────────────────────

type NewLine = { type: BillLine['type']; meterKey: string | null; description: string; quantity: number; unitRate: number; amount: number; used?: number; included?: number }

async function insertInvoice(c: PoolClient, inv: {
  id: number; schoolId: number; kind: 'usage' | 'plan' | 'recharge'; number: string; billMonth: string | null; planTermId: number | null
  notes: string | null; billDate: string; lines: NewLine[]; createdBy: string
}): Promise<boolean> {
  const subtotal = inv.lines.reduce((s, l) => s + paise(l.amount), 0) / 100
  const gst = gstFor(subtotal)
  const total = (paise(subtotal) + paise(gst)) / 100
  const dueDate = addDays(inv.billDate, DUE_DAYS)
  const planFee = inv.lines.filter(l => l.type === 'plan_fee').reduce((s, l) => s + l.amount, 0)
  const { rowCount } = await c.query(
    `INSERT INTO saas_invoices (id, school_id, invoice_number, invoice_date, due_date, status, kind, bill_month, plan_term_id,
                                notes, plan_fee, subtotal, gst_amount, total_amount, paid_amount, generated_by, generated_at)
     VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8::date, $9, $10, $11, $12, $13, $14, 0, $15, NOW())
     ON CONFLICT (school_id, bill_month) WHERE kind = 'usage' DO NOTHING`,
    [inv.id, inv.schoolId, inv.number, inv.billDate, dueDate, billStatus(total, 0, dueDate), inv.kind, inv.billMonth,
     inv.planTermId, inv.notes, planFee, subtotal, gst, total, inv.createdBy],
  )
  if (!rowCount) return false
  await c.query(SNAPSHOT_BILL_TO, [inv.id])
  for (const l of inv.lines) {
    await c.query(
      `INSERT INTO saas_invoice_items (invoice_id, school_id, item_type, description, quantity, unit_rate, amount, meter_key, used, included, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [inv.id, inv.schoolId, l.type, l.description, l.quantity, l.unitRate, l.amount, l.meterKey, l.used ?? null, l.included ?? null, inv.createdBy],
    )
  }
  return true
}

async function inTransaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const out = await fn(c)
    await c.query('COMMIT')
    return out
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

const nextInvoiceId = async (c: PoolClient) =>
  Number((await c.query<{ id: string }>(`SELECT nextval('saas_invoices_id_seq') AS id`)).rows[0].id)

// One school's usage bill for a month. Returns the new bill id, or null when that month's bill already exists.
async function createUsageBill(schoolId: number, month: string): Promise<number | null> {
  const { start, end } = monthBoundsIST(month)
  const exists = await pool.query(`SELECT 1 FROM saas_invoices WHERE kind = 'usage' AND school_id = $1 AND bill_month = $2::date`, [schoolId, start])
  if (exists.rowCount) return null

  const lines: NewLine[] = []
  const [usage, meters, term] = await Promise.all([
    getMonthUsage(month, schoolId),
    pool.query<{ key: string; name: string }>(`SELECT key, name FROM usage_meters WHERE is_billable ORDER BY sort_order, key`),
    pool.query<{ id: number; tier: string; agreed_price: number }>(
      `SELECT id, tier, agreed_price::float8 AS agreed_price FROM school_plan_terms
       WHERE school_id = $1 AND billing_period = 'monthly' AND start_date < $3::date AND end_date >= $2::date
       ORDER BY start_date DESC, id DESC LIMIT 1`,
      [schoolId, start, end]),
  ])
  for (const m of meters.rows) {
    const used = usage.find(u => u.meterKey === m.key)?.quantity ?? 0
    if (used <= 0) continue
    const price = await getEffectivePrice(schoolId, m.key, month)
    if (!price || !price.billable) continue
    const { extraUnits, amount } = computeCharge(used, price)
    if (amount <= 0) continue
    lines.push({
      type: 'usage', meterKey: m.key, quantity: extraUnits, unitRate: price.unitPrice, amount, used, included: price.included,
      description: `${m.name}: ${used.toLocaleString('en-IN')} used, ${price.included.toLocaleString('en-IN')} included`,
    })
  }
  const plan = term.rows[0]
  if (plan && paise(plan.agreed_price) > 0) {
    const tierName = plan.tier.charAt(0).toUpperCase() + plan.tier.slice(1)
    lines.push({ type: 'plan_fee', meterKey: null, description: `${tierName} plan, ${monthName(month)}`, quantity: 1, unitRate: plan.agreed_price, amount: plan.agreed_price })
  }

  const yyyymm = month.replace('-', '')
  return inTransaction(async c => {
    const adj = await c.query<{ id: number; amount: number; description: string }>(
      `SELECT id, amount::float8 AS amount, description FROM billing_adjustments
       WHERE school_id = $1 AND applied_invoice_id IS NULL ORDER BY id FOR UPDATE`, [schoolId])
    for (const a of adj.rows) lines.push({ type: 'adjustment', meterKey: null, description: a.description, quantity: 1, unitRate: a.amount, amount: a.amount })

    const id = await nextInvoiceId(c)
    const sum = lines.reduce((s, l) => s + paise(l.amount), 0)
    // Credits larger than the charges: this bill is ₹0 and the rest carries to the next one.
    if (sum < 0) lines.push({ type: 'adjustment', meterKey: null, description: 'Credit carried to next bill', quantity: 1, unitRate: -sum / 100, amount: -sum / 100 })
    const number = sum > 0 ? `WLYL-${yyyymm}-${schoolId}-${id}` : `NC-${yyyymm}-${schoolId}-${id}`
    const created = await insertInvoice(c, {
      id, schoolId, kind: 'usage', number, billMonth: start, planTermId: plan?.id ?? null, notes: null,
      billDate: `${nextMonth(month)}-01`, lines, createdBy: 'automatic',
    })
    if (!created) return null
    // Usage bills (monthly plans) can be paid online through their own pay link too.
    if (sum > 0) await c.query(`UPDATE saas_invoices SET pay_token = $2 WHERE id = $1`, [id, newPayToken()])
    if (adj.rows.length) await c.query(`UPDATE billing_adjustments SET applied_invoice_id = $1 WHERE id = ANY($2)`, [id, adj.rows.map(a => a.id)])
    if (sum < 0) {
      await c.query(
        `INSERT INTO billing_adjustments (school_id, source_invoice_id, amount, description, created_by) VALUES ($1, $2, $3, $4, 'automatic')`,
        [schoolId, id, sum / 100, `Credit carried from ${monthName(month)} bill`])
    }
    return id
  })
}

export async function runMonthlyBills(month: string): Promise<{ created: number; skipped: number; failed: { schoolId: number; schoolName: string; error: string }[] }> {
  const { start, end } = monthBoundsIST(month)
  const { rows: schools } = await pool.query<{ id: number; name: string }>(
    `SELECT s.id, s.name FROM schools s LEFT JOIN school_subscriptions ss ON ss.school_id = s.id
     WHERE s.deleted_at IS NULL
       AND (COALESCE(ss.tier, 'none') <> 'none'
            OR EXISTS (SELECT 1 FROM usage_daily u WHERE u.school_id = s.id AND u.day >= $1::date AND u.day < $2::date))
     ORDER BY s.id`,
    [start, end],
  )
  let created = 0, skipped = 0
  const failed: { schoolId: number; schoolName: string; error: string }[] = []
  for (const s of schools) {
    try {
      const id = await createUsageBill(s.id, month)
      if (id == null) { skipped++; continue }
      created++
      await sendAndStamp(id).catch(err => console.error('[bills] send failed', id, err))
    } catch (err) {
      console.error('[bills] bill failed', s.id, err)
      failed.push({ schoolId: s.id, schoolName: s.name, error: err instanceof Error ? err.message : String(err) })
    }
  }
  await pool.query(`INSERT INTO billing_runs (bill_month, created, failed) VALUES ($1::date, $2, $3)`, [start, created, JSON.stringify(failed)])
  await pool.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES (NULL, NULL, 'billing_run', 'billing_run', NULL, $1, $2)`,
    [month, JSON.stringify({ created, skipped, failed: failed.length })],
  ).catch(err => console.error('[audit/billing_run]', err))
  return { created, skipped, failed }
}

// requiresPayment: the school must pay to use the plan — locked from lockFrom (DOCS/PAYMENTS-WORKFLOW.md §2).
// onPaid: a plan change switched on only when the bill is paid in full (termId is then null until it is).
// discount: shown as its own line (list price, then the discount and its reason); input.amount is the net.
// asRequest: a payment request (PR-…) — the tax invoice number and date are issued only when it is paid
// (issueTaxInvoice), so a school that never pays never gets a tax invoice (PAYMENTS-WORKFLOW.md O1).
export async function createPlanBill(input: {
  schoolId: number; termId: number | null; title: string; amount: number; billDate: string; createdBy: string
  requiresPayment?: { serviceFrom: string; lockFrom: string }; onPaid?: PlanChange
  discount?: { amount: number; reason: string }; asRequest?: boolean
}): Promise<number> {
  const id = await inTransaction(async c => {
    const id = await nextInvoiceId(c)
    const asRequest = input.asRequest === true && paise(input.amount) > 0
    const number = asRequest ? `PR-${input.billDate.slice(0, 4)}-${id}`
      : paise(input.amount) > 0 ? `WLYL-P-${input.billDate.slice(0, 4)}-${id}` : `NC-P-${input.billDate.slice(0, 4)}-${id}`
    const disc = input.discount && paise(input.discount.amount) > 0 ? input.discount : null
    const gross = disc ? (paise(input.amount) + paise(disc.amount)) / 100 : input.amount
    await insertInvoice(c, {
      id, schoolId: input.schoolId, kind: 'plan', number, billMonth: null, planTermId: input.termId, notes: input.title,
      billDate: input.billDate, createdBy: input.createdBy,
      lines: [
        { type: 'plan_fee', meterKey: null, description: input.title, quantity: 1, unitRate: gross, amount: gross },
        ...(disc ? [{ type: 'discount' as const, meterKey: null, description: `Discount: ${disc.reason}`, quantity: 1, unitRate: -disc.amount, amount: -disc.amount }] : []),
      ],
    })
    if (asRequest) await c.query(`UPDATE saas_invoices SET is_request = TRUE WHERE id = $1`, [id])
    // Every plan bill can be paid online through its secret link; a pay-first bill also locks the school until paid.
    const payFirst = input.requiresPayment && paise(input.amount) > 0 ? input.requiresPayment : null
    await c.query(
      `UPDATE saas_invoices SET pay_token = $2, requires_payment = $3, service_from = $4::date, lock_from = $5::date, on_paid = $6 WHERE id = $1`,
      [id, newPayToken(), !!payFirst, payFirst?.serviceFrom ?? null, payFirst?.lockFrom ?? null, input.onPaid ? JSON.stringify(input.onPaid) : null])
    return id
  })
  await sendAndStamp(id).catch(err => console.error('[bills] send failed', id, err))
  return id
}

// A paid online WhatsApp recharge: a tax invoice for the recharge amount (+18% GST), created already paid
// (Cashfree collected it), emailed, and listed with the school's other bills. The credit and the 5% fee are
// stated on it. Called once per paid recharge; the recharge row keeps the bill id so it is never made twice.
export async function createRechargeBill(input: {
  schoolId: number; orderId: string; amount: number; credit: number; fee: number; feePercent: number
  paymentRef: string | null; paidOn: string; createdBy: string
}): Promise<{ id: number; number: string }> {
  const out = await inTransaction(async c => {
    const id = await nextInvoiceId(c)
    const number = `WLYL-R-${input.paidOn.slice(0, 7).replace('-', '')}-${input.schoolId}-${id}`
    const title = `WhatsApp credit recharge ${inr(input.amount)}`
    await insertInvoice(c, {
      id, schoolId: input.schoolId, kind: 'recharge', number, billMonth: null, planTermId: null, notes: title,
      billDate: input.paidOn, createdBy: input.createdBy,
      lines: [{
        type: 'recharge', meterKey: null, quantity: 1, unitRate: input.amount, amount: input.amount,
        description: input.fee > 0
          ? `WhatsApp credit recharge (${inr(input.credit)} credit added after ${input.feePercent}% platform fee ${inr(input.fee)})`
          : `WhatsApp credit recharge (${inr(input.credit)} credit added)`,
      }],
    })
    const { rows: [inv] } = await c.query<{ total: number }>(`SELECT total_amount::float8 AS total FROM saas_invoices WHERE id = $1`, [id])
    await c.query(
      `INSERT INTO saas_payments (school_id, invoice_id, amount, payment_mode, transaction_ref, payment_date, recorded_by, notes)
       VALUES ($1, $2, $3, 'cashfree', $4, $5::date, 'Cashfree (automatic)', $6)`,
      [input.schoolId, id, inv.total, input.paymentRef, input.paidOn, `Order ${input.orderId}`])
    await c.query(`UPDATE saas_invoices SET paid_amount = total_amount, paid_at = NOW(), status = 'paid', updated_at = NOW() WHERE id = $1`, [id])
    return { id, number }
  })
  await sendAndStamp(out.id).catch(err => console.error('[bills] recharge bill email failed', out.id, err))
  return out
}

// ── Reminders, payments, adjustments ────────────────────────────────────────

export async function sendOverdueReminders(): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `SELECT id FROM saas_invoices
     WHERE kind IN ('usage', 'plan') AND paid_amount < total_amount AND due_date < $1::date AND cancelled_at IS NULL
       AND NOT (requires_payment AND lock_from > $1::date)
       AND (last_reminder_at IS NULL OR last_reminder_at < NOW() - make_interval(days => $2))`,
    [todayIST(), REMINDER_DAYS],
  )
  let count = 0
  for (const { id } of rows) {
    try {
      const bill = await getBill(id)
      if (await emailBill(bill, 'reminder')) count++
      // Stamped even with no recipients, so a school without an admin email isn't retried every day.
      await pool.query(`UPDATE saas_invoices SET last_reminder_at = NOW(), status = 'overdue', updated_at = NOW() WHERE id = $1`, [id])
    } catch (err) {
      console.error('[bills] reminder failed', id, err)
    }
  }
  return count
}

type PaymentInput = Omit<Extract<BillAction, { action: 'record_payment' }>, 'action' | 'method'> & { method: Extract<BillAction, { action: 'record_payment' }>['method'] | 'cashfree' }

export async function recordPayment(billId: number, input: PaymentInput, actor: string): Promise<Bill> {
  const paidInFull = await inTransaction(async c => {
    const { rows: [inv] } = await c.query<{ school_id: number; total: number; paid: number; invoice_date: string; due_date: string; cancelled: boolean }>(
      `SELECT school_id, total_amount::float8 AS total, paid_amount::float8 AS paid,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date, to_char(due_date, 'YYYY-MM-DD') AS due_date, cancelled_at IS NOT NULL AS cancelled
       FROM saas_invoices WHERE id = $1 AND kind IN ('usage', 'plan') FOR UPDATE`, [billId])
    if (!inv) throw new BillError('Bill not found', 404)
    if (inv.cancelled) throw new BillError('This bill was cancelled')
    const left = paise(inv.total) - paise(inv.paid)
    const amt = paise(input.amount)
    if (amt <= 0) throw new BillError('Amount must be more than ₹0')
    if (left <= 0) throw new BillError('This bill is already paid')
    if (amt > left) throw new BillError(`Amount can't be more than ${inr(left / 100)} left to pay`)
    if (input.paidOn > todayIST()) throw new BillError("Payment date can't be in the future")
    if (input.paidOn < inv.invoice_date) throw new BillError("Payment date can't be before the bill date")
    await c.query(
      `INSERT INTO saas_payments (school_id, invoice_id, amount, payment_mode, transaction_ref, payment_date, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7)`,
      [inv.school_id, billId, amt / 100, input.method, input.reference?.trim() || null, input.paidOn, actor])
    const paid = (paise(inv.paid) + amt) / 100
    await c.query(
      `UPDATE saas_invoices SET paid_amount = $2, status = $3, paid_at = CASE WHEN $4 THEN NOW() ELSE paid_at END, updated_at = NOW() WHERE id = $1`,
      [billId, paid, billStatus(inv.total, paid, inv.due_date), amt === left])
    return amt === left
  })
  if (paidInFull) await afterPaidInFull(billId).catch(err => console.error('[bills] after paid failed — check the plan', billId, err))
  return getBill(billId)
}

// A bill paid in full switches on what it paid for: a billed plan change (upgrade), or a renewal term's
// new end date. Safe to repeat (on_paid_applied_at; dates only move forward).
async function afterPaidInFull(billId: number): Promise<void> {
  await applyPaidPlanChange(billId)
  if (await issueTaxInvoice(billId)) {
    // A new school's first bill: its plan starts the day it is paid (it was locked until now), and its admin
    // gets the invoice and login details (lib/planOnboarding.ts — loaded here to avoid an import cycle).
    const { onRequestPaid } = await import('./planOnboarding')
    await onRequestPaid(billId).catch(err => console.error('[bills] activation messages failed', billId, err))
    return
  }
  const { rows: [t] } = await pool.query<{ school_id: number; tier: string; start: string; end: string; cur_end: string | null; cur_tier: string | null }>(
    `SELECT i.school_id, t.tier, t.start_date::text AS start, t.end_date::text AS end, s.plan_end_date::text AS cur_end, ss.tier AS cur_tier
       FROM saas_invoices i JOIN school_plan_terms t ON t.id = i.plan_term_id JOIN schools s ON s.id = i.school_id
       LEFT JOIN school_subscriptions ss ON ss.school_id = i.school_id
      WHERE i.id = $1 AND i.kind = 'plan' AND i.requires_payment`, [billId])
  // A paid renewal of the same plan that starts the day after the current end: the school's end date moves
  // now (a different tier waits for its start day — applyStartingTerms).
  if (t && t.cur_end && t.tier === t.cur_tier && t.start === addDays(t.cur_end, 1)) {
    await pool.query(`UPDATE schools SET plan_end_date = $2::date WHERE id = $1 AND plan_end_date = $3::date`, [t.school_id, t.end, t.cur_end])
  }
}

// Payment request paid in full → it becomes the tax invoice: number WLYL-P-<year>-<id>, dated today. Once only.
// A term that started on the request date and was never used (the school was locked) moves to start today.
export async function issueTaxInvoice(billId: number, today = todayIST()): Promise<boolean> {
  return inTransaction(async c => {
    const { rows: [inv] } = await c.query<{ school_id: number; term_id: number | null; start: string | null; end: string | null; period: string | null; bill_date: string }>(
      `SELECT i.school_id, i.plan_term_id AS term_id, t.start_date::text AS start, t.end_date::text AS end, t.billing_period AS period,
              i.invoice_date::text AS bill_date
         FROM saas_invoices i LEFT JOIN school_plan_terms t ON t.id = i.plan_term_id
        WHERE i.id = $1 AND i.is_request AND i.invoice_issued_at IS NULL AND i.paid_amount >= i.total_amount FOR UPDATE OF i`, [billId])
    if (!inv) return false
    await c.query(
      `UPDATE saas_invoices SET invoice_number = $2, invoice_date = $3::date, invoice_issued_at = NOW(), is_request = FALSE,
              requires_payment = FALSE, updated_at = NOW() WHERE id = $1`,
      [billId, `WLYL-P-${today.slice(0, 4)}-${billId}`, today])
    await c.query(SNAPSHOT_BILL_TO, [billId])
    if (inv.term_id && inv.start && inv.end && inv.start >= inv.bill_date && inv.start < today) {
      const newEnd = addDays(addYearsTo(today, 1), -1)
      await c.query(`UPDATE school_plan_terms SET start_date = $2::date, end_date = $3::date WHERE id = $1`, [inv.term_id, today, inv.period === 'yearly' ? newEnd : inv.end])
      await c.query(`UPDATE schools SET plan_start_date = $2::date, plan_end_date = $3::date WHERE id = $1 AND plan_start_date = $4::date`,
        [inv.school_id, today, inv.period === 'yearly' ? newEnd : inv.end, inv.start])
    }
    return true
  })
}
const addYearsTo = (date: string, years: number) => {
  const y = +date.slice(0, 4) + years, m = +date.slice(5, 7), d = +date.slice(8, 10)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${y}-${date.slice(5, 7)}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export async function applyPaidPlanChange(billId: number, today = todayIST()): Promise<'applied' | 'expired' | null> {
  const out = await inTransaction(async c => {
    const { rows: [inv] } = await c.query<{ school_id: number; on_paid: PlanChange }>(
      `SELECT school_id, on_paid FROM saas_invoices
        WHERE id = $1 AND on_paid IS NOT NULL AND on_paid_applied_at IS NULL AND paid_amount >= total_amount AND cancelled_at IS NULL FOR UPDATE`, [billId])
    if (!inv) return null
    const ch = inv.on_paid
    const { rows: [from] } = await c.query<{ tier: string }>(`SELECT tier FROM school_subscriptions WHERE school_id = $1`, [inv.school_id])
    if (ch.endDate < today) {
      // Paid after the term it was for had ended: nothing to switch on. Platform Admin decides (refund or credit).
      await c.query(`UPDATE saas_invoices SET on_paid_applied_at = NOW() WHERE id = $1`, [billId])
      return { result: 'expired' as const, schoolId: inv.school_id, ch, from: from?.tier ?? 'none', termId: null }
    }
    const { rows: [term] } = await c.query<{ id: number }>(
      `INSERT INTO school_plan_terms (school_id, tier, start_date, end_date, billing_period, list_price, agreed_price, discount_reason, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [inv.school_id, ch.tier, ch.startDate, ch.endDate, ch.billingPeriod, ch.listPrice, ch.agreedPrice, ch.discountReason, ch.createdBy])
    await c.query(
      `INSERT INTO school_subscriptions (school_id, tier, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (school_id) DO UPDATE SET tier = $2, updated_at = NOW()`, [inv.school_id, ch.tier])
    await c.query(`UPDATE saas_invoices SET on_paid_applied_at = NOW(), plan_term_id = $2 WHERE id = $1`, [billId, term.id])
    return { result: 'applied' as const, schoolId: inv.school_id, ch, from: from?.tier ?? 'none', termId: term.id }
  })
  if (!out) return null
  await pool.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES (NULL, NULL, $1, 'school', $2, (SELECT name FROM schools WHERE id = $2), $3)`,
    [out.result === 'applied' ? 'plan_change_paid' : 'plan_change_paid_too_late', out.schoolId,
     JSON.stringify({ bill_id: billId, from: out.from, to: out.ch.tier, term_id: out.termId, end: out.ch.endDate })],
  ).catch(err => console.error('[audit/plan_change_paid]', err))
  if (out.result === 'expired') console.error(`[bills] plan change on bill ${billId} was paid after its term ended — review it in Billing`)
  return out.result
}

// Platform Admin cancels a bill nobody has paid (wrong amount, the school does not want to renew). It is never
// payable again and never locks. A cancelled renewal also removes its not-yet-started term and stops automatic
// renewal for the school until a plan is saved again. GST: a cancelled tax invoice needs a credit note (CA).
export async function cancelBill(billId: number, reason: string): Promise<void> {
  await inTransaction(async c => {
    const { rows: [inv] } = await c.query<{ school_id: number; paid: number; kind: string; term_id: number | null; start: string | null; cancelled: boolean }>(
      `SELECT i.school_id, i.paid_amount::float8 AS paid, i.kind, i.plan_term_id AS term_id, t.start_date::text AS start, i.cancelled_at IS NOT NULL AS cancelled
         FROM saas_invoices i LEFT JOIN school_plan_terms t ON t.id = i.plan_term_id WHERE i.id = $1 FOR UPDATE OF i`, [billId])
    if (!inv) throw new BillError('Bill not found', 404)
    if (inv.kind !== 'plan') throw new BillError('Only plan bills can be cancelled. Correct a usage bill with an adjustment.')
    if (inv.cancelled) throw new BillError('This bill is already cancelled')
    if (paise(inv.paid) > 0) throw new BillError('Money was received on this bill, so it can’t be cancelled')
    const { rows: [busy] } = await c.query(`SELECT 1 FROM bill_payment_orders WHERE invoice_id = $1 AND status = 'created' AND created_at > NOW() - INTERVAL '30 minutes'`, [billId])
    if (busy) throw new BillError('Someone started paying this bill in the last 30 minutes. Try again later, or wait for the payment.')
    await c.query(
      `UPDATE saas_invoices SET cancelled_at = NOW(), cancel_reason = $2, status = 'cancelled', requires_payment = FALSE, updated_at = NOW() WHERE id = $1`,
      [billId, reason])
    if (inv.term_id && inv.start && inv.start > todayIST()) {
      await c.query(`UPDATE saas_invoices SET plan_term_id = NULL WHERE id = $1`, [billId])
      await c.query(`DELETE FROM school_plan_terms WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM saas_invoices WHERE plan_term_id = $1)`, [inv.term_id])
      await c.query(`UPDATE schools SET plan_auto_renew = FALSE WHERE id = $1`, [inv.school_id])
    }
  })
}

export async function addAdjustment(billId: number, amount: number, description: string, actor: string): Promise<void> {
  const { rowCount } = await pool.query(
    `INSERT INTO billing_adjustments (school_id, source_invoice_id, amount, description, created_by)
     SELECT school_id, id, $2, $3, $4 FROM saas_invoices WHERE id = $1 AND kind IN ('usage', 'plan')`,
    [billId, paise(amount) / 100, description, actor])
  if (!rowCount) throw new BillError('Bill not found', 404)
}

export async function resendBill(billId: number): Promise<void> {
  const bill = await getBill(billId)
  if (paise(bill.total) === 0) throw new BillError('A no-charge bill is never emailed')
  if (!(await emailBill(bill))) throw new BillError('No active school admin or principal email to send to')
  await pool.query(`UPDATE saas_invoices SET sent_at = NOW() WHERE id = $1`, [billId])
}

// Starts plan terms that were saved for later (a downgrade at the end of a yearly term): switches the
// school's plan and dates on the term's first day and raises its plan bill then. Safe to repeat.
export async function applyStartingTerms(today = todayIST()): Promise<number> {
  const { rows } = await pool.query<{ id: number; school_id: number; tier: string; start: string; end: string; period: string; agreed: number; name: string | null }>(
    `SELECT DISTINCT ON (t.school_id) t.id, t.school_id, t.tier, t.start_date::text AS start, t.end_date::text AS end,
            t.billing_period AS period, t.agreed_price::float8 AS agreed, pp.display_name AS name
     FROM school_plan_terms t
     JOIN school_subscriptions ss ON ss.school_id = t.school_id
     LEFT JOIN plan_pricing pp ON pp.tier = t.tier
     -- Only terms saved ahead of their start (created before the day they begin), started in the last
     -- week (catch-up if the job missed a day): never overrides a plan someone changed by hand since.
     WHERE t.start_date <= $1::date AND t.start_date > $1::date - 7 AND t.end_date >= $1::date
       AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date < t.start_date
     ORDER BY t.school_id, t.start_date DESC, t.id DESC`,
    [today],
  )
  let started = 0
  for (const t of rows) {
    try {
      const { rowCount } = await pool.query(
        `UPDATE school_subscriptions SET tier = $2, updated_at = NOW() WHERE school_id = $1 AND tier IS DISTINCT FROM $2`, [t.school_id, t.tier])
      // Same plan (an automatic renewal): only the dates move, and only forward.
      const { rowCount: moved } = await pool.query(
        `UPDATE schools SET plan_start_date = $2::date, plan_end_date = $3::date WHERE id = $1 AND ($4 OR plan_end_date IS NULL OR plan_end_date < $2::date)`,
        [t.school_id, t.start, t.end, !!rowCount])
      if (!rowCount && !moved) continue
      const billed = await pool.query(`SELECT 1 FROM saas_invoices WHERE plan_term_id = $1`, [t.id])
      if (t.period === 'yearly' && t.agreed > 0 && !billed.rowCount) {
        // Normally billed 15 days earlier by createRenewalBills; this is the catch-up. Renewal rules: 7 days to pay.
        await createPlanBill({
          schoolId: t.school_id, termId: t.id, title: `Plan · ${t.name ?? t.tier} ${t.start.slice(0, 4)}–${t.end.slice(2, 4)}`, amount: t.agreed, billDate: today, createdBy: 'system',
          requiresPayment: { serviceFrom: t.start, lockFrom: addDays(t.start, RENEWAL_GRACE_DAYS) },
        })
      }
      await pool.query(
        `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
         VALUES (NULL, NULL, 'plan_term_started', 'school', $1, NULL, $2)`,
        [t.school_id, JSON.stringify({ term_id: t.id, tier: t.tier, start: t.start, end: t.end })],
      ).catch(err => console.error('[audit/plan_term_started]', err))
      started++
    } catch (err) {
      console.error('[bills] starting term failed', t.id, err)
    }
  }
  return started
}
