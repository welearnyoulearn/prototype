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

type Person = { name: string | null; mobile: string | null; email: string | null }
type Contacts = {
  name: string; adminId: number | null; admin: Person
  principal: Person | null; correspondent: Person | null; accountant: Person | null; salesOwner: string | null
}

// Who to tell what (DOCS/SCHOOL-ONBOARDING.md §1): the admin always; the accountant gets bills, pay links and
// invoices; the principal and correspondent get the welcome.
async function contacts(schoolId: number): Promise<Contacts> {
  const { rows: [s] } = await pool.query<{ name: string; phone: string | null; admin_id: number | null; admin_name: string | null; admin_email: string | null; admin_mobile: string | null; owner: string | null }>(
    `SELECT s.name, s.phone, u.id AS admin_id, COALESCE(p.full_name, u.full_name) AS admin_name, u.email AS admin_email, p.phone AS admin_mobile,
            o.full_name AS owner
       FROM schools s
       LEFT JOIN users u ON u.school_id = s.id AND u.is_primary_admin
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN users o ON o.id = s.sales_owner_id
      WHERE s.id = $1`, [schoolId])
  if (!s) throw new OnboardingError('School not found', 404)
  const { rows } = await pool.query<{ role: string; name: string; mobile: string | null; email: string | null }>(
    `SELECT role, name, mobile, email FROM school_contacts WHERE school_id = $1`, [schoolId])
  const pick = (role: string) => rows.find(r => r.role === role) ?? null
  return {
    name: s.name, adminId: s.admin_id, salesOwner: s.owner,
    admin: { name: s.admin_name, mobile: s.admin_mobile ?? s.phone, email: s.admin_email },
    principal: pick('principal'), correspondent: pick('correspondent'), accountant: pick('accountant'),
  }
}

// Different people only: the same mobile never gets the same message twice.
function uniqueBy<T>(list: (T | null)[], key: (t: T) => string | null): T[] {
  const seen = new Set<string>()
  return list.filter((t): t is T => !!t && !!key(t) && !seen.has(key(t)!) && !!seen.add(key(t)!))
}

// The pay link on WhatsApp to the admin and the accountant (and email when asked — createPlanBill already
// emails a new bill, to the admin, principal and accountant).
export async function sendPayLink(billId: number, opts: { email: boolean } = { email: true }): Promise<{ whatsapp: string; email: boolean }> {
  const bill = await getBill(billId)
  if (bill.status === 'cancelled') throw new OnboardingError('This bill was cancelled')
  const token = bill.payUrl ? bill.payUrl.split('/pay/')[1] : null
  if (!token) throw new OnboardingError('This bill is already paid')
  const c = await contacts(bill.schoolId)
  const left = (paise(bill.total) - paise(bill.paid)) / 100
  let whatsapp = 'no_phone'
  for (const [i, p] of uniqueBy([c.admin, c.accountant], x => x.mobile).entries()) {
    const sent = await sendPlatformTemplate({
      schoolId: bill.schoolId, to: p.mobile!, recipientName: p.name, template: 'plan_payment_link', buttonPath: `pay/${token}`,
      params: { school_name: c.name, plan: bill.title, amount: inr(left), due: bill.isRequest ? 'to activate your account' : `by ${longDate(bill.dueDate)}` },
    })
    // The admin's message is the one the live status follows.
    if (i === 0) {
      whatsapp = sent.status
      if (sent.messageId) await pool.query(`UPDATE saas_invoices SET link_wa_message_id = $2 WHERE id = $1`, [billId, sent.messageId])
    }
  }
  let email = false
  if (opts.email) email = await resendBill(billId).then(() => true).catch(() => false)
  await pool.query(`UPDATE saas_invoices SET link_sent_at = NOW() WHERE id = $1`, [billId])
  return { whatsapp, email }
}

const CHECKLIST = ['School logo and receipt header', 'Classes and sections (already created from the classes you run)', 'Staff accounts',
  'Students and parents (Excel import)', 'Fee structure']

// A payment request has just become a tax invoice (lib/bills.ts issueTaxInvoice). In this order
// (DOCS/SCHOOL-ONBOARDING.md §4): 1. the invoice PDF to the admin and accountant; 2. the welcome to the admin,
// principal and correspondent, with the setup checklist; 3. the admin's login (set-password link, 3 days)
// and the website link — in the welcome. Once only: the welcome is claimed with welcome_pending.
export async function onRequestPaid(billId: number): Promise<void> {
  const bill = await getBill(billId)
  const c = await contacts(bill.schoolId)
  const { rows: [s] } = await pool.query<{ plan_end_date: string | null }>(`SELECT plan_end_date::text FROM schools WHERE id = $1`, [bill.schoolId])
  const pdf = bill.invoiceUrl
  const validUntil = s?.plan_end_date ? longDate(s.plan_end_date) : '—'
  const support = [process.env.LEGAL_CONTACT_PHONE, process.env.LEGAL_CONTACT_EMAIL].filter(Boolean).join(' · ') || 'reply to this message'

  // 1. Invoice
  for (const [i, p] of uniqueBy([c.admin, c.accountant], x => x.mobile).entries()) {
    const sent = await sendPlatformTemplate({
      schoolId: bill.schoolId, to: p.mobile!, recipientName: p.name, template: 'plan_payment_received',
      document: pdf ? { link: pdf, filename: `${bill.number ?? 'invoice'}.pdf` } : undefined,
      params: { school_name: c.name, amount: inr(bill.paid), plan: bill.title, valid_until: validUntil, invoice_number: bill.number ?? '' },
    })
    if (i === 0 && sent.messageId) await pool.query(`UPDATE saas_invoices SET receipt_wa_message_id = $2 WHERE id = $1`, [billId, sent.messageId])
  }
  const invoiceHtml = `<p>Thank you — we received <strong>${inr(bill.paid)}</strong> for <strong>${escapeHtml(bill.title)}</strong>, active until <strong>${escapeHtml(validUntil)}</strong>.</p>
<p>Your tax invoice <strong>${escapeHtml(bill.number ?? '')}</strong>${pdf ? `: <a href="${escapeHtml(pdf)}">download the PDF</a>` : ''}. It is also in Settings → Plan &amp; billing → Bills.</p>`
  for (const p of uniqueBy([c.admin, c.accountant], x => x.email?.toLowerCase() ?? null)) {
    await sendMail(p.email!, `${c.name}: payment received — tax invoice ${bill.number}`, invoiceHtml, { schoolId: bill.schoolId, source: 'billing.invoice' })
      .catch(err => console.error('[onboarding] invoice email failed', err))
  }

  // 2 + 3. Welcome, checklist and login — only for a new school, once.
  const { rowCount } = await pool.query(`UPDATE schools SET welcome_pending = FALSE WHERE id = $1 AND welcome_pending`, [bill.schoolId])
  if (!rowCount) return
  let setupPath: string | null = null
  if (c.adminId) {
    const token = generateResetToken()
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES ($1, $2, NOW() + make_interval(hours => $3))`,
      [c.adminId, hashResetToken(token), WELCOME_LINK_HOURS])
    setupPath = `reset-password?token=${token}`
  }
  const contactName = c.salesOwner ?? 'the WLYL team'
  if (c.admin.mobile) {
    await sendPlatformTemplate({
      schoolId: bill.schoolId, to: c.admin.mobile, recipientName: c.admin.name, template: 'school_welcome', buttonPath: setupPath ?? 'login?role=school',
      params: { school_name: c.name, login_id: c.admin.email ?? '', contact_name: contactName, support },
    })
  }
  const site = appUrl()
  const welcome = (forAdmin: boolean) => `<h2 style="margin:0 0 8px">Welcome to WeLearnYouLearn, ${escapeHtml(c.name)}!</h2>
<p>Thank you for choosing us. We are glad to work with you — your WLYL contact is <strong>${escapeHtml(contactName)}</strong>, and help is always one message away: ${escapeHtml(support)}.</p>
<p><strong>Your setup checklist</strong> (it is also on your dashboard and ticks itself as you go):</p>
<ol>${CHECKLIST.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ol>
${forAdmin
  ? `<p><strong>Your login</strong><br>Website: <a href="${site}/login?role=school">${site}/login</a><br>Login: ${escapeHtml(c.admin.email ?? '')}</p>
${setupPath ? `<p><a href="${escapeHtml(`${site}/${setupPath}`)}" style="display:inline-block;padding:10px 18px;background:#245b46;color:#fff;border-radius:8px;text-decoration:none">Set your password and sign in</a></p>
<p style="font-size:13px;color:#4b5563">This link works for ${WELCOME_LINK_HOURS / 24} days. After that, use "Forgot password" on the login page.</p>` : ''}`
  : `<p>Your school admin, ${escapeHtml(c.admin.name ?? '')} (${escapeHtml(c.admin.email ?? '')}), has received the login details and can add you as a user. Website: <a href="${site}">${site}</a></p>`}`
  const people: { email: string; admin: boolean }[] = uniqueBy([
    c.admin.email ? { email: c.admin.email.toLowerCase(), admin: true } : null,
    c.principal?.email ? { email: c.principal.email.toLowerCase(), admin: false } : null,
    c.correspondent?.email ? { email: c.correspondent.email.toLowerCase(), admin: false } : null,
  ], x => x.email)
  for (const p of people) {
    await sendMail(p.email, `Welcome to WeLearnYouLearn — ${c.name} is ready`, welcome(p.admin), { schoolId: bill.schoolId, source: 'onboarding.welcome' })
      .catch(err => console.error('[onboarding] welcome email failed', err))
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

