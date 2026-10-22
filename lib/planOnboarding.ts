// Onboarding a school with payment — DOCS/PAYMENTS-WORKFLOW.md §2.5 (decisions O1–O4).
//
//   Platform Admin picks plan + price (optional discount) → the school, its plan term and a PAYMENT REQUEST
//   (PR-…) are created; the school is locked until it is paid; the pay link goes to the admin on WhatsApp
//   and email → the school pays (online, or Platform Admin records it) → the request becomes the TAX
//   INVOICE (WLYL-P-…, dated the payment day), the term starts that day, and the admin gets the invoice PDF
//   and their login details on WhatsApp and email. Full payment only online (O2).
//
// WhatsApp messages here are WLYL's own (sendPlatformTemplate): never charged to the school's credit.
import pool from './db'
import { sendMail, escapeHtml } from './email'
import { generateResetToken, hashResetToken } from './auth'
import { createPlanBill, getBill, resendBill, todayIST } from './bills'
import { sendPlatformTemplate } from './whatsapp'
import { addDays, addYears } from './planExpiry'

const paise = (n: number) => Math.round(n * 100)
const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const yearsLabel = (start: string, end: string) => start.slice(0, 4) === end.slice(0, 4) ? start.slice(0, 4) : `${start.slice(0, 4)}–${end.slice(2, 4)}`
// Set-password links sent after payment stay valid for 3 days (the admin may not open WhatsApp at once).
const WELCOME_LINK_HOURS = 72

export class OnboardingError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export type PlanChoice = {
  tier: 'basic' | 'standard' | 'premium'
  billingPeriod: 'yearly' | 'monthly'
  discount: { type: 'none' | 'percent' | 'amount'; value: number; reason: string; renews: boolean }
}

export type PlanQuote = { planName: string; listPrice: number; discount: number; price: number; gst: number; total: number }

// The same numbers the wizard shows live and the bill will carry.
export async function quotePlan(choice: PlanChoice): Promise<PlanQuote> {
  const { rows: [pp] } = await pool.query<{ name: string; monthly: number | null; yearly: number | null }>(
    `SELECT display_name AS name, monthly_price::float8 AS monthly, yearly_price::float8 AS yearly FROM plan_pricing WHERE tier = $1`, [choice.tier])
  const listPrice = choice.billingPeriod === 'yearly' ? pp?.yearly : pp?.monthly
  if (!pp || listPrice == null) throw new OnboardingError(`Set a ${choice.billingPeriod} price for this plan on Plans & Pricing first`)
  const d = choice.discount
  let discount = 0
  if (d.type === 'percent') {
    if (!(d.value > 0 && d.value <= 100)) throw new OnboardingError('Discount must be between 1% and 100%')
    discount = Math.round(listPrice * d.value) / 100
  } else if (d.type === 'amount') {
    if (!(d.value > 0 && d.value <= listPrice)) throw new OnboardingError(`Discount must be between ₹1 and the list price ${inr(listPrice)}`)
    discount = Math.round(d.value * 100) / 100
  }
  if (discount > 0 && d.reason.trim().length < 3) throw new OnboardingError('Give a reason for the discount')
  const price = (paise(listPrice) - paise(discount)) / 100
  const gst = Math.round(paise(price) * 18 / 100) / 100
  return { planName: pp.name, listPrice, discount, price, gst, total: (paise(price) + paise(gst)) / 100 }
}

// Called right after the school and its admin were created. Returns the bill, or null when nothing is to be
// paid now (monthly plans are billed monthly; a 100% discount is complimentary) — then the caller sends the
// login details at once, as before.
export async function startNewSchoolPlan(schoolId: number, choice: PlanChoice, actor: { id: number; name: string }): Promise<{ billId: number | null; quote: PlanQuote }> {
  const quote = await quotePlan(choice)
  const today = todayIST()
  const end = addDays(addYears(today, 1), -1)
  const { rows: [term] } = await pool.query<{ id: number }>(
    `INSERT INTO school_plan_terms (school_id, tier, start_date, end_date, billing_period, list_price, agreed_price, discount_reason, created_by, renew_at_list)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [schoolId, choice.tier, today, end, choice.billingPeriod, quote.listPrice, quote.price,
     quote.discount > 0 ? choice.discount.reason.trim() : null, actor.name, quote.discount > 0 && !choice.discount.renews])
  await pool.query(
    `INSERT INTO school_subscriptions (school_id, tier, updated_at) VALUES ($1,$2,NOW())
     ON CONFLICT (school_id) DO UPDATE SET tier = $2, updated_at = NOW()`, [schoolId, choice.tier])
  await pool.query(`UPDATE schools SET plan_start_date = $2, plan_end_date = $3 WHERE id = $1`, [schoolId, today, end])

  let billId: number | null = null
  if (choice.billingPeriod === 'yearly') {
    const payNow = paise(quote.price) > 0
    if (payNow) await pool.query(`UPDATE schools SET welcome_pending = TRUE WHERE id = $1`, [schoolId])
    billId = await createPlanBill({
      schoolId, termId: term.id, amount: quote.price, billDate: today, createdBy: actor.name,
      title: `Plan · ${quote.planName} ${yearsLabel(today, end)}`,
      discount: quote.discount > 0 ? { amount: quote.discount, reason: choice.discount.reason.trim() } : undefined,
      asRequest: payNow, requiresPayment: payNow ? { serviceFrom: today, lockFrom: today } : undefined,
    })
    if (payNow) await sendPayLink(billId, { email: false })
    else billId = null
  }
  await pool.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES ($1, (SELECT email FROM users WHERE id = $1), 'onboard_plan', 'school', $2, (SELECT name FROM schools WHERE id = $2), $3)`,
    [actor.id, schoolId, JSON.stringify({ ...choice, quote, bill_id: billId })],
  ).catch(err => console.error('[audit/onboard_plan]', err))
  return { billId, quote }
}

async function contact(schoolId: number): Promise<{ name: string; phone: string | null; adminName: string | null; adminEmail: string | null; adminId: number | null; address: string | null; city: string | null }> {
  const { rows: [s] } = await pool.query<{ name: string; phone: string | null; address: string | null; city: string | null; admin_name: string | null; admin_email: string | null; admin_id: number | null }>(
    `SELECT s.name, s.phone, s.address, s.city, u.full_name AS admin_name, u.email AS admin_email, u.id AS admin_id
       FROM schools s LEFT JOIN users u ON u.school_id = s.id AND u.is_primary_admin
      WHERE s.id = $1`, [schoolId])
  if (!s) throw new OnboardingError('School not found', 404)
  return { name: s.name, phone: s.phone, adminName: s.admin_name, adminEmail: s.admin_email, adminId: s.admin_id, address: s.address, city: s.city }
}

// The pay link on WhatsApp (and email when asked — createPlanBill already emails a new bill).
export async function sendPayLink(billId: number, opts: { email: boolean } = { email: true }): Promise<{ whatsapp: string; email: boolean }> {
  const bill = await getBill(billId)
  if (bill.status === 'cancelled') throw new OnboardingError('This bill was cancelled')
  const token = bill.payUrl ? bill.payUrl.split('/pay/')[1] : null
  if (!token) throw new OnboardingError('This bill is already paid')
  const c = await contact(bill.schoolId)
  const left = (paise(bill.total) - paise(bill.paid)) / 100
  let whatsapp = 'no_phone'
  if (c.phone) {
    const sent = await sendPlatformTemplate({
      schoolId: bill.schoolId, to: c.phone, recipientName: c.adminName, template: 'plan_payment_link', buttonPath: `pay/${token}`,
      params: { school_name: c.name, plan: bill.title, amount: inr(left), due: bill.isRequest ? 'to activate your account' : `by ${longDate(bill.dueDate)}` },
    })
    whatsapp = sent.status
    if (sent.messageId) await pool.query(`UPDATE saas_invoices SET link_wa_message_id = $2 WHERE id = $1`, [billId, sent.messageId])
  }
  let email = false
  if (opts.email) {
    email = await resendBill(billId).then(() => true).catch(() => false)
  }
  await pool.query(`UPDATE saas_invoices SET link_sent_at = NOW() WHERE id = $1`, [billId])
  return { whatsapp, email }
}

// A payment request has just become a tax invoice (lib/bills.ts issueTaxInvoice): the admin gets the
// invoice PDF and — for a new school — the set-password link, on WhatsApp and by email. Once only.
export async function onRequestPaid(billId: number): Promise<void> {
  const bill = await getBill(billId)
  const c = await contact(bill.schoolId)
  const { rows: [s] } = await pool.query<{ plan_end_date: string | null }>(`SELECT plan_end_date::text FROM schools WHERE id = $1`, [bill.schoolId])

  // Login details only now (O4): claim the pending welcome so it goes out once.
  let setupPath: string | null = null
  const { rowCount } = await pool.query(`UPDATE schools SET welcome_pending = FALSE WHERE id = $1 AND welcome_pending`, [bill.schoolId])
  if (rowCount && c.adminId) {
    const token = generateResetToken()
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES ($1, $2, NOW() + make_interval(hours => $3))`,
      [c.adminId, hashResetToken(token), WELCOME_LINK_HOURS])
    setupPath = `reset-password?token=${token}`
  }
  const pdf = bill.invoiceUrl
  const validUntil = s?.plan_end_date ? longDate(s.plan_end_date) : '—'

  if (c.phone) {
    const sent = await sendPlatformTemplate({
      schoolId: bill.schoolId, to: c.phone, recipientName: c.adminName, template: 'plan_payment_received',
      buttonPath: setupPath ?? 'login?role=school',
      document: pdf ? { link: pdf, filename: `${bill.number ?? 'invoice'}.pdf` } : undefined,
      params: { school_name: c.name, amount: inr(bill.paid), plan: bill.title, valid_until: validUntil, invoice_number: bill.number ?? '' },
    })
    if (sent.messageId) await pool.query(`UPDATE saas_invoices SET receipt_wa_message_id = $2 WHERE id = $1`, [billId, sent.messageId])
  }

  if (c.adminEmail) {
    const setupUrl = setupPath ? `${appUrl()}/${setupPath}` : null
    const html = `<p>Thank you — we received <strong>${inr(bill.paid)}</strong>. Your <strong>${escapeHtml(bill.title)}</strong> is active until <strong>${escapeHtml(validUntil)}</strong>.</p>
<p>Tax invoice <strong>${escapeHtml(bill.number ?? '')}</strong>${pdf ? `: <a href="${escapeHtml(pdf)}">download the PDF</a>` : ''}.</p>
${setupUrl ? `<p><a href="${escapeHtml(setupUrl)}" style="display:inline-block;padding:10px 18px;background:#245b46;color:#fff;border-radius:8px;text-decoration:none">Set your password and sign in</a></p>
<p style="font-size:13px;color:#4b5563">This link works for ${WELCOME_LINK_HOURS / 24} days. Your login is this email address.</p>` : `<p>Sign in at <a href="${appUrl()}/login?role=school">${appUrl()}/login</a>.</p>`}`
    await sendMail(c.adminEmail, `${c.name}: payment received — your WLYL plan is active (${bill.number})`, html, { schoolId: bill.schoolId, source: 'billing.activated' })
      .catch(err => console.error('[onboarding] email failed', err))
  }
}

export type OnboardingStatus = {
  billId: number; number: string | null; isRequest: boolean; total: number; paid: number; status: string
  payUrl: string | null; invoiceUrl: string | null; linkSentAt: string | null
  linkMessage: { status: string; failureReason: string | null } | null
  receiptMessage: { status: string; failureReason: string | null } | null
  lastAttempt: { status: string; createdAt: string } | null
  active: boolean; welcomeSent: boolean
}

// The live status Platform Admin watches after sending the link (polled every few seconds).
export async function onboardingStatus(schoolId: number): Promise<OnboardingStatus | null> {
  const { rows: [b] } = await pool.query<{ id: number; link_sent_at: string | null; link_id: number | null; receipt_id: number | null }>(
    `SELECT id, link_sent_at, link_wa_message_id AS link_id, receipt_wa_message_id AS receipt_id FROM saas_invoices
      WHERE school_id = $1 AND kind = 'plan' ORDER BY id DESC LIMIT 1`, [schoolId])
  if (!b) return null
  const bill = await getBill(b.id)
  const msg = async (id: number | null) => {
    if (!id) return null
    const { rows: [m] } = await pool.query<{ status: string; failure_reason: string | null }>(`SELECT status, failure_reason FROM whatsapp_messages WHERE id = $1`, [id])
    return m ? { status: m.status, failureReason: m.failure_reason } : null
  }
  const { rows: [o] } = await pool.query<{ status: string; created_at: string }>(
    `SELECT status, created_at FROM bill_payment_orders WHERE invoice_id = $1 ORDER BY id DESC LIMIT 1`, [b.id])
  const { rows: [s] } = await pool.query<{ welcome_pending: boolean }>(`SELECT welcome_pending FROM schools WHERE id = $1`, [schoolId])
  return {
    billId: b.id, number: bill.number, isRequest: bill.isRequest, total: bill.total, paid: bill.paid, status: bill.status,
    payUrl: bill.payUrl, invoiceUrl: bill.invoiceUrl, linkSentAt: b.link_sent_at ? new Date(b.link_sent_at).toISOString() : null,
    linkMessage: await msg(b.link_id), receiptMessage: await msg(b.receipt_id),
    lastAttempt: o ? { status: o.status, createdAt: new Date(o.created_at).toISOString() } : null,
    active: paise(bill.paid) >= paise(bill.total) && bill.status !== 'cancelled', welcomeSent: !s?.welcome_pending,
  }
}

