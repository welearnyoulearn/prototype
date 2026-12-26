// Cashfree payment links on the bills WLYL sends schools (#650).
//
// Each unpaid bill gets one live link for the amount left to pay. The link opens UPI straight away on a phone.
// It goes in the bill email and reminders, Platform Admin can copy it or share it on WhatsApp, and the school's
// admin can pay from Plan & billing. When Cashfree says money came in, the bill marks itself paid.
//
// What we believe about a payment always comes from Cashfree's own API (the link and its paid orders), never
// from a webhook body or a browser: a webhook or a return to our page only tells us to go and look.
// Each paid Cashfree order is recorded once (saas_bill_pay_orders), so repeated webhooks and syncs are harmless.
import { randomBytes } from 'node:crypto'
import QRCode from 'qrcode'
import type { Pool, PoolClient } from 'pg'
import pool from './db'
import { ensureBillPayLinkSchema } from './billPayLinksSchema'
import { BillError, billStatus, todayIST } from './bills'
import { cashfreeConfig, cancelLink, createLink, getLink, getPaidLinkOrders, type CashfreeConfig, type CashfreeLinkOrder } from './cashfree'
import { BILL_LINK_ID } from './cashfreeWebhook'
import type { PayLinkView } from './billingTypes'

const LINK_DAYS = 30
const REUSE_MARGIN_DAYS = 2
const paise = (n: number) => Math.round(n * 100)

// The tables exist after the next schema run; this covers a database one build behind, once per server.
let schemaReady: Promise<void> | null = null
export const payLinkTablesReady = () => (schemaReady ??= ensureBillPayLinkSchema(pool).catch(err => { schemaReady = null; throw err }))

export const payOnlineEnabled = () => cashfreeConfig() !== null

type LinkRow = { link_id: string; invoice_id: number; school_id: number; env: string; status: string; amount: number; link_url: string; expires_at: string }

// ── Recording a paid order ──────────────────────────────────────────────────

// Records one paid Cashfree order against its bill. Returns false when it was already recorded.
// More than the bill's balance (the school also paid by hand, say) is credited to the next bill.
export async function recordLinkOrder(link: Pick<LinkRow, 'link_id' | 'invoice_id' | 'school_id'>, order: Pick<CashfreeLinkOrder, 'order_id' | 'order_amount'> & Partial<Pick<CashfreeLinkOrder, 'cf_order_id'>>): Promise<boolean> {
  const amount = paise(order.order_amount)
  if (!order.order_id || !(amount > 0)) return false
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const claimed = await c.query(
      `INSERT INTO saas_bill_pay_orders (order_id, link_id, invoice_id, amount, applied) VALUES ($1, $2, $3, $4, 0)
       ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
      [order.order_id, link.link_id, link.invoice_id, amount / 100])
    if (!claimed.rowCount) { await c.query('ROLLBACK'); return false }
    const { rows: [inv] } = await c.query<{ invoice_number: string; total: number; paid: number; due_date: string }>(
      `SELECT invoice_number, total_amount::float8 AS total, paid_amount::float8 AS paid, to_char(due_date, 'YYYY-MM-DD') AS due_date
       FROM saas_invoices WHERE id = $1 FOR UPDATE`, [link.invoice_id])
    const left = Math.max(0, paise(inv.total) - paise(inv.paid))
    const applied = Math.min(amount, left)
    const excess = amount - applied
    let paymentId: number | null = null
    let adjustmentId: number | null = null
    if (applied > 0) {
      const { rows: [p] } = await c.query<{ id: number }>(
        `INSERT INTO saas_payments (school_id, invoice_id, amount, payment_mode, transaction_ref, payment_date, recorded_by, notes)
         VALUES ($1, $2, $3, 'cashfree', $4, $5::date, 'Cashfree (paid online)', $6) RETURNING id`,
        [link.school_id, link.invoice_id, applied / 100, order.order_id, todayIST(), `Payment link ${link.link_id}${order.cf_order_id ? ` · Cashfree order ${order.cf_order_id}` : ''}`])
      paymentId = p.id
      const paid = (paise(inv.paid) + applied) / 100
      await c.query(
        `UPDATE saas_invoices SET paid_amount = $2, status = $3, paid_at = CASE WHEN $4 THEN NOW() ELSE paid_at END, updated_at = NOW() WHERE id = $1`,
        [link.invoice_id, paid, billStatus(inv.total, paid, inv.due_date), applied === left])
    }
    if (excess > 0) {
      const { rows: [a] } = await c.query<{ id: number }>(
        `INSERT INTO billing_adjustments (school_id, source_invoice_id, amount, description, created_by)
         VALUES ($1, $2, $3, $4, 'cashfree') RETURNING id`,
        [link.school_id, link.invoice_id, -excess / 100, `Paid ₹${(excess / 100).toFixed(2)} more than bill ${inv.invoice_number} online, credited`])
      adjustmentId = a.id
    }
    await c.query(`UPDATE saas_bill_pay_orders SET applied = $2, payment_id = $3, adjustment_id = $4 WHERE order_id = $1`,
      [order.order_id, applied / 100, paymentId, adjustmentId])
    await c.query(
      `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
       VALUES (NULL, NULL, 'cashfree_bill_payment', 'saas_invoice', $1, $2, $3)`,
      [link.invoice_id, inv.invoice_number, JSON.stringify({ order_id: order.order_id, link_id: link.link_id, amount: amount / 100, applied: applied / 100, credited: excess / 100 })])
    await c.query('COMMIT')
    return true
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

// ── Syncing with Cashfree ───────────────────────────────────────────────────

async function linkRow(linkId: string, db: Pool | PoolClient = pool): Promise<LinkRow | null> {
  const { rows: [row] } = await db.query<LinkRow>(
    `SELECT link_id, invoice_id, school_id, env, status, amount::float8 AS amount, link_url, expires_at::text AS expires_at
     FROM saas_bill_pay_links WHERE link_id = $1`, [linkId])
  return row ?? null
}

// Reads one link and its paid orders from Cashfree and records any payment not yet recorded.
// Returns how many new payments were recorded. A link made in the other Cashfree mode is left alone.
export async function syncPayLink(linkId: string, cfg: CashfreeConfig | null = cashfreeConfig()): Promise<number> {
  if (!cfg || !BILL_LINK_ID.test(linkId)) return 0
  await payLinkTablesReady()
  const row = await linkRow(linkId)
  if (!row || row.env !== cfg.env) return 0
  const link = await getLink(cfg, linkId)
  let recorded = 0
  if (paise(link.link_amount_paid ?? 0) > 0) {
    for (const order of await getPaidLinkOrders(cfg, linkId)) {
      if (order.order_status !== 'PAID') continue
      if (await recordLinkOrder(row, order)) recorded++
    }
  }
  await pool.query(`UPDATE saas_bill_pay_links SET status = $2, amount_paid = $3, checked_at = NOW() WHERE link_id = $1`,
    [linkId, link.link_status, link.link_amount_paid ?? 0])
  return recorded
}

// Every link of a bill that could still hold a payment we haven't seen.
export async function syncBillPayLinks(billId: number): Promise<number> {
  const cfg = cashfreeConfig()
  if (!cfg) return 0
  await payLinkTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM saas_bill_pay_links
     WHERE invoice_id = $1 AND env = $2 AND (status IN ('ACTIVE', 'PARTIALLY_PAID') OR checked_at IS NULL)
     ORDER BY id`, [billId, cfg.env])
  let recorded = 0
  for (const r of rows) recorded += await syncPayLink(r.link_id, cfg)
  return recorded
}

// Daily, from the billing cron: catches any payment whose webhook never arrived.
export async function syncOpenPayLinks(): Promise<{ checked: number; recorded: number; failed: number }> {
  const cfg = cashfreeConfig()
  if (!cfg) return { checked: 0, recorded: 0, failed: 0 }
  await payLinkTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM saas_bill_pay_links
     WHERE env = $1 AND (status IN ('ACTIVE', 'PARTIALLY_PAID') OR checked_at IS NULL)
     ORDER BY id LIMIT 300`, [cfg.env])
  let recorded = 0, failed = 0
  for (const r of rows) {
    try { recorded += await syncPayLink(r.link_id, cfg) } catch (err) { failed++; console.error('[billPayLinks] sync failed', r.link_id, err) }
  }
  return { checked: rows.length, recorded, failed }
}

// After a payment recorded by hand the old link asks for the wrong amount: look at it, then close it.
export async function closeOpenPayLinks(billId: number): Promise<void> {
  const cfg = cashfreeConfig()
  if (!cfg) return
  await syncBillPayLinks(billId)
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM saas_bill_pay_links WHERE invoice_id = $1 AND env = $2 AND status = 'ACTIVE'`, [billId, cfg.env])
  for (const r of rows) {
    try {
      const link = await cancelLink(cfg, r.link_id)
      await pool.query(`UPDATE saas_bill_pay_links SET status = $2, checked_at = NOW() WHERE link_id = $1`, [r.link_id, link.link_status ?? 'CANCELLED'])
    } catch (err) {
      // Paid or expired in the meantime: the next sync records whatever happened.
      console.error('[billPayLinks] cancel failed', r.link_id, err)
      await syncPayLink(r.link_id, cfg).catch(e => console.error('[billPayLinks] sync after cancel failed', r.link_id, e))
    }
  }
}

// ── Getting a link to pay ───────────────────────────────────────────────────

// Who Cashfree shows as paying: the school's accountant, else another contact, else the school's own phone.
// Cashfree needs a mobile number.
export async function billPayer(schoolId: number, db: Pool | PoolClient = pool): Promise<{ name: string; phone: string; email: string | null } | null> {
  const { rows } = await db.query<{ name: string; phone: string | null; email: string | null }>(
    `SELECT name, mobile AS phone, email FROM school_contacts WHERE school_id = $1
       ORDER BY CASE role WHEN 'accountant' THEN 1 WHEN 'correspondent' THEN 2 ELSE 3 END`, [schoolId])
  const { rows: [school] } = await db.query<{ name: string; legal_name: string | null; phone: string | null; email: string | null }>(
    `SELECT name, legal_name, phone, email FROM schools WHERE id = $1`, [schoolId])
  const mobile = (p: string | null) => { const d = (p ?? '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : null }
  const contact = rows.find(r => mobile(r.phone))
  const phone = mobile(contact?.phone ?? null) ?? mobile(school?.phone ?? null)
  if (!phone || !school) return null
  const email = (contact?.email || school.email || '').trim() || null
  return { name: contact?.name || school.legal_name || school.name, phone, email }
}

const appUrl = () => (process.env.APP_URL || '').replace(/\/+$/, '')
export const payReturnUrl = (linkId: string) => appUrl() ? `${appUrl()}/pay/done?link=${encodeURIComponent(linkId)}` : null
// Cashfree only calls https addresses.
export const notifyUrl = () => appUrl().startsWith('https://') ? `${appUrl()}/api/payments/cashfree/webhook` : null

export type PayLink = { url: string; amount: number; expiresAt: string }

// The live link for what is left to pay on this bill: reuses one that still fits, otherwise closes the old
// ones and makes a new one. null when online payment is off. Throws BillError when the bill can't be paid online.
export async function ensurePayLink(billId: number, actor: string): Promise<PayLink | null> {
  const cfg = cashfreeConfig()
  if (!cfg) return null
  await syncBillPayLinks(billId) // a payment on an older link changes what is left

  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    // One link maker per bill at a time, so two clicks never make two live links.
    await c.query(`SELECT pg_advisory_xact_lock(650, $1)`, [billId])
    const { rows: [inv] } = await c.query<{ school_id: number; number: string; total: number; paid: number; kind: string; title: string | null; month: string | null }>(
      `SELECT i.school_id, i.invoice_number AS number, i.total_amount::float8 AS total, i.paid_amount::float8 AS paid, i.kind,
              i.notes AS title, to_char(i.bill_month, 'Mon YYYY') AS month
       FROM saas_invoices i WHERE i.id = $1 AND i.kind IN ('usage', 'plan')`, [billId])
    if (!inv) throw new BillError('Bill not found', 404)
    const left = paise(inv.total) - paise(inv.paid)
    if (paise(inv.total) <= 0) throw new BillError('This bill has nothing to pay')
    if (left <= 0) throw new BillError('This bill is already paid')

    const { rows: [reuse] } = await c.query<{ link_url: string; expires_at: string }>(
      `SELECT link_url, expires_at FROM saas_bill_pay_links
       WHERE invoice_id = $1 AND env = $2 AND status = 'ACTIVE' AND amount = $3 AND expires_at > NOW() + make_interval(days => $4)
       ORDER BY id DESC LIMIT 1`, [billId, cfg.env, left / 100, REUSE_MARGIN_DAYS])
    if (reuse) { await c.query('COMMIT'); return { url: reuse.link_url, amount: left / 100, expiresAt: new Date(reuse.expires_at).toISOString() } }

    const payer = await billPayer(inv.school_id, c)
    if (!payer) throw new BillError('Add a mobile number for the school’s accountant or the school itself first: Cashfree needs one to take a payment.', 409)

    // Close older live links first, so only one amount can ever be paid.
    const { rows: old } = await c.query<{ link_id: string }>(
      `SELECT link_id FROM saas_bill_pay_links WHERE invoice_id = $1 AND env = $2 AND status = 'ACTIVE'`, [billId, cfg.env])
    for (const o of old) {
      try {
        const done = await cancelLink(cfg, o.link_id)
        await c.query(`UPDATE saas_bill_pay_links SET status = $2, checked_at = NOW() WHERE link_id = $1`, [o.link_id, done.link_status ?? 'CANCELLED'])
      } catch (err) {
        // It may have just been paid: don't risk a second live link.
        console.error('[billPayLinks] could not close old link', o.link_id, err)
        throw new BillError('The previous pay link for this bill is still open. Try again in a minute.', 409)
      }
    }

    const linkId = `wlyl-bill-${billId}-${randomBytes(5).toString('hex')}`
    const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000)
    const what = inv.kind === 'usage' && inv.month ? `${inv.month} usage` : (inv.title ?? 'Plan')
    const link = await createLink(cfg, {
      linkId, amount: left / 100, purpose: `WLYL bill ${inv.number}: ${what}`,
      customer: payer, expiresAt, notifyUrl: notifyUrl(), returnUrl: payReturnUrl(linkId),
      notes: { bill_id: String(billId), bill_number: inv.number, school_id: String(inv.school_id) },
    })
    await c.query(
      `INSERT INTO saas_bill_pay_links (invoice_id, school_id, link_id, cf_link_id, link_url, amount, env, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [billId, inv.school_id, linkId, link.cf_link_id != null ? String(link.cf_link_id) : null, link.link_url, left / 100, cfg.env,
       link.link_status || 'ACTIVE', expiresAt.toISOString(), actor])
    await c.query('COMMIT')
    return { url: link.link_url, amount: left / 100, expiresAt: expiresAt.toISOString() }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

// The link plus a QR code of it, for a screen to show or a person to forward.
export async function payLinkView(link: PayLink, extra: Pick<PayLinkView, 'phone' | 'email'> = {}): Promise<PayLinkView> {
  const qr = await QRCode.toDataURL(link.url, { margin: 1, width: 280, errorCorrectionLevel: 'M' })
  return { ...link, qr, ...extra }
}

// For the page Cashfree sends the payer back to: look at the link, then say whether it is paid.
// Answers only paid / not yet and the amount, nothing about the school.
export async function payLinkOutcome(linkId: string): Promise<{ found: boolean; paid: boolean; amount: number | null }> {
  if (!BILL_LINK_ID.test(linkId) || !cashfreeConfig()) return { found: false, paid: false, amount: null }
  await payLinkTablesReady()
  const before = await linkRow(linkId)
  if (!before) return { found: false, paid: false, amount: null }
  await syncPayLink(linkId).catch(err => console.error('[billPayLinks] return sync failed', linkId, err))
  const { rows: [r] } = await pool.query<{ paid: boolean; amount: number }>(
    `SELECT EXISTS (SELECT 1 FROM saas_bill_pay_orders o WHERE o.link_id = l.link_id) AS paid, l.amount::float8 AS amount
     FROM saas_bill_pay_links l WHERE l.link_id = $1`, [linkId])
  return { found: true, paid: !!r?.paid, amount: r?.amount ?? null }
}
