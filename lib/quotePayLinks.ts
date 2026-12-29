// A sales quote's first payment, paid online when the school accepts the quote (#657).
//
// The salesperson gets one Cashfree link (and its QR) for what is left of the quote's "First payment" and sends it with
// the quote on WhatsApp or email. The link opens UPI straight away on a phone. Paying it is the school's yes: the quote
// turns Won by itself. The school is usually not in WLYL yet, so the money waits against the quote. When the school is
// added and its plan set from the quote, the payment is applied to the plan bill (a saas_payments row), and anything
// more than that bill becomes a credit on the next bill (billing_adjustments), so nothing paid is ever lost.
//
// As with bills (#650), what we believe about a payment always comes from Cashfree's own API (the link and its paid
// orders), never from a webhook body or a browser. Each paid order is recorded once (sales_quote_pay_orders), so repeated
// webhooks and syncs are harmless. The links are on WLYL's own Cashfree account (CASHFREE_APP_ID / CASHFREE_SECRET_KEY).
import { randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import pool from './db'
import { ensureQuotePayLinkSchema } from './quotePayLinksSchema'
import { salesSchemaReady } from './sales/schema'
import { BillError, billStatus } from './bills'
import { closeOpenPayLinks, notifyUrl, payLinkTablesReady, payReturnUrl, type PayLink } from './billPayLinks'
import { cashfreeConfig, cancelLink, createLink, getLink, getPaidLinkOrders, type CashfreeConfig, type CashfreeLinkOrder } from './cashfree'
import { QUOTE_LINK_ID } from './cashfreeWebhook'
import { paise, quoteLinkExpiry, quotePayBlock, quotePayLeft, splitQuotePayment } from './sales/quotePay'
import { quoteNumber, type QuoteStatus } from './sales/quotes'
import type { QuoteTotals } from './sales/calc'

const REUSE_MARGIN_DAYS = 2
// Statuses a payment moves to Won: paying is the school's yes.
const ACCEPTS: readonly QuoteStatus[] = ['draft', 'approved', 'sent']

// The tables exist after the next schema run; this covers a database one build behind, once per server.
let schemaReady: Promise<void> | null = null
export const quotePayTablesReady = () => (schemaReady ??= (async () => {
  await salesSchemaReady(pool)
  await payLinkTablesReady()
  await ensureQuotePayLinkSchema(pool)
})().catch(err => { schemaReady = null; throw err }))

type QuoteRow = {
  id: number; status: QuoteStatus; school_name: string; contact_name: string; contact_phone: string; contact_email: string
  totals: QuoteTotals; valid_until: string | null; plan_set_at: Date | null; school_id: number | null; created_at: Date
}
const QUOTE_COLS = `id, status, school_name, contact_name, contact_phone, contact_email, totals,
  to_char(valid_until, 'YYYY-MM-DD') AS valid_until, plan_set_at, school_id, created_at`
const numberOf = (q: Pick<QuoteRow, 'id' | 'created_at'>) => quoteNumber(q.id, q.created_at.toISOString())

type LinkRow = { link_id: string; quote_id: number; env: string }

// ── Recording a paid order ──────────────────────────────────────────────────

// Records one paid Cashfree order against its quote, and turns the quote Won if it was still open. Returns false when
// it was already recorded. If the school is already added, the payment goes on to its plan bill straight away.
export async function recordQuoteOrder(link: Pick<LinkRow, 'link_id' | 'quote_id'>, order: Pick<CashfreeLinkOrder, 'order_id' | 'order_amount'> & Partial<Pick<CashfreeLinkOrder, 'cf_order_id'>>): Promise<boolean> {
  const amount = paise(order.order_amount)
  if (!order.order_id || !(amount > 0)) return false
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const claimed = await c.query(
      `INSERT INTO sales_quote_pay_orders (order_id, link_id, quote_id, cf_order_id, amount) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
      [order.order_id, link.link_id, link.quote_id, order.cf_order_id != null ? String(order.cf_order_id) : null, amount / 100])
    if (!claimed.rowCount) { await c.query('ROLLBACK'); return false }
    const { rows: [q] } = await c.query<Pick<QuoteRow, 'id' | 'status' | 'school_name' | 'created_at'>>(
      `SELECT id, status, school_name, created_at FROM sales_quotes WHERE id = $1 FOR UPDATE`, [link.quote_id])
    const won = !!q && ACCEPTS.includes(q.status)
    if (won) await c.query(`UPDATE sales_quotes SET status = 'won', closed_at = NOW(), updated_at = NOW() WHERE id = $1`, [link.quote_id])
    await c.query(
      `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
       VALUES (NULL, NULL, 'cashfree_quote_payment', 'sales_quote', $1, $2, $3)`,
      [link.quote_id, q?.school_name ?? null, JSON.stringify({
        number: q ? numberOf(q) : null, order_id: order.order_id, cf_order_id: order.cf_order_id ?? null, link_id: link.link_id,
        amount: amount / 100, from: q?.status ?? null, to: won ? 'won' : (q?.status ?? null),
      })])
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
  await applyQuotePayments(link.quote_id).catch(err => console.error('[quotePayLinks] apply after payment failed', link.quote_id, err))
  return true
}

// ── Applying a payment to the school's bills ────────────────────────────────

// Puts this quote's waiting payments on the school's newest unpaid plan bill, and the rest on the next bill as a
// credit. Waits (does nothing) until the quote is linked to a school and that school has a plan bill or its plan is
// set from the quote (a monthly plan has no plan bill: the whole payment is a credit). Returns how many it applied.
export async function applyQuotePayments(quoteId: number): Promise<number> {
  await quotePayTablesReady()
  let billToClose: number | null = null
  let count = 0
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [q] } = await c.query<Pick<QuoteRow, 'id' | 'school_id' | 'plan_set_at' | 'school_name' | 'created_at'>>(
      `SELECT id, school_id, plan_set_at, school_name, created_at FROM sales_quotes WHERE id = $1 FOR UPDATE`, [quoteId])
    if (!q?.school_id) { await c.query('ROLLBACK'); return 0 }
    const { rows: orders } = await c.query<{ order_id: string; cf_order_id: string | null; amount: number; paid_on: string }>(
      `SELECT order_id, cf_order_id, amount::float8 AS amount, to_char(recorded_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS paid_on
       FROM sales_quote_pay_orders WHERE quote_id = $1 AND applied_at IS NULL ORDER BY recorded_at, order_id FOR UPDATE`, [quoteId])
    if (!orders.length) { await c.query('ROLLBACK'); return 0 }
    const { rows: [bill] } = await c.query<{ id: number; invoice_number: string; total: number; paid: number; due_date: string }>(
      `SELECT id, invoice_number, total_amount::float8 AS total, paid_amount::float8 AS paid, to_char(due_date, 'YYYY-MM-DD') AS due_date
       FROM saas_invoices WHERE school_id = $1 AND kind = 'plan' AND total_amount > paid_amount
       ORDER BY invoice_date DESC, id DESC LIMIT 1 FOR UPDATE`, [q.school_id])
    if (!bill && !q.plan_set_at) { await c.query('ROLLBACK'); return 0 }

    const number = numberOf(q)
    let paidOnBill = bill ? paise(bill.paid) : 0
    for (const o of orders) {
      const amount = paise(o.amount)
      const left = bill ? Math.max(0, paise(bill.total) - paidOnBill) : 0
      const { applied, credit } = splitQuotePayment(amount, left)
      const ref = `Cashfree order ${o.cf_order_id ?? o.order_id}`
      let paymentId: number | null = null
      let adjustmentId: number | null = null
      if (bill && applied > 0) {
        const { rows: [p] } = await c.query<{ id: number }>(
          `INSERT INTO saas_payments (school_id, invoice_id, amount, payment_mode, transaction_ref, payment_date, recorded_by, notes)
           VALUES ($1, $2, $3, 'cashfree', $4, $5::date, 'Cashfree (paid online with the quote)', $6) RETURNING id`,
          [q.school_id, bill.id, applied / 100, o.order_id, o.paid_on, `First payment for quote ${number}, paid when the school accepted it · ${ref}`])
        paymentId = p.id
        paidOnBill += applied
        await c.query(
          `UPDATE saas_invoices SET paid_amount = $2, status = $3, paid_at = CASE WHEN $4 THEN NOW() ELSE paid_at END, updated_at = NOW() WHERE id = $1`,
          [bill.id, paidOnBill / 100, billStatus(bill.total, paidOnBill / 100, bill.due_date), paidOnBill >= paise(bill.total)])
        billToClose = bill.id
      }
      if (credit > 0) {
        const { rows: [a] } = await c.query<{ id: number }>(
          `INSERT INTO billing_adjustments (school_id, source_invoice_id, amount, description, created_by)
           VALUES ($1, $2, $3, $4, 'cashfree') RETURNING id`,
          [q.school_id, bill?.id ?? null, -credit / 100,
           bill ? `Paid ₹${(credit / 100).toFixed(2)} with quote ${number} more than bill ${bill.invoice_number}, credited`
                : `Paid ₹${(credit / 100).toFixed(2)} online with quote ${number}, credited`])
        adjustmentId = a.id
      }
      await c.query(
        `UPDATE sales_quote_pay_orders SET school_id = $2, invoice_id = $3, applied = $4, payment_id = $5, adjustment_id = $6, applied_at = NOW()
         WHERE order_id = $1`, [o.order_id, q.school_id, bill && applied > 0 ? bill.id : null, applied / 100, paymentId, adjustmentId])
      await c.query(
        `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
         VALUES (NULL, NULL, 'cashfree_quote_payment_applied', 'sales_quote', $1, $2, $3)`,
        [quoteId, q.school_name, JSON.stringify({ number, order_id: o.order_id, school_id: q.school_id, bill_id: bill?.id ?? null,
          bill_number: bill?.invoice_number ?? null, amount: amount / 100, applied: applied / 100, credited: credit / 100 })])
      count++
    }
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
  // A pay link already made for the plan bill asks for the old amount: close it (a new one is made when asked).
  if (billToClose) await closeOpenPayLinks(billToClose).catch(err => console.error('[quotePayLinks] close bill links', billToClose, err))
  return count
}

/** The same, found by the school the quote was linked to. Called when a plan bill is made, before it is emailed. */
export async function applyQuotePaymentsForSchool(schoolId: number): Promise<number> {
  await quotePayTablesReady()
  const { rows: [q] } = await pool.query<{ id: number }>(
    `SELECT q.id FROM sales_quotes q WHERE q.school_id = $1
       AND EXISTS (SELECT 1 FROM sales_quote_pay_orders o WHERE o.quote_id = q.id AND o.applied_at IS NULL)`, [schoolId])
  return q ? applyQuotePayments(q.id) : 0
}

// ── Syncing with Cashfree ───────────────────────────────────────────────────

async function linkRow(linkId: string): Promise<LinkRow | null> {
  const { rows: [row] } = await pool.query<LinkRow>(`SELECT link_id, quote_id, env FROM sales_quote_pay_links WHERE link_id = $1`, [linkId])
  return row ?? null
}

// Reads one link and its paid orders from Cashfree and records any payment not yet recorded. Returns how many new
// payments were recorded. A link made in the other Cashfree mode (test or live) is left alone.
export async function syncQuotePayLink(linkId: string, cfg: CashfreeConfig | null = cashfreeConfig()): Promise<number> {
  if (!cfg || !QUOTE_LINK_ID.test(linkId)) return 0
  await quotePayTablesReady()
  const row = await linkRow(linkId)
  if (!row || row.env !== cfg.env) return 0
  const link = await getLink(cfg, linkId)
  let recorded = 0
  if (paise(link.link_amount_paid ?? 0) > 0) {
    for (const order of await getPaidLinkOrders(cfg, linkId)) {
      if (order.order_status !== 'PAID') continue
      if (await recordQuoteOrder(row, order)) recorded++
    }
  }
  await pool.query(`UPDATE sales_quote_pay_links SET status = $2, amount_paid = $3, checked_at = NOW() WHERE link_id = $1`,
    [linkId, link.link_status, link.link_amount_paid ?? 0])
  return recorded
}

// Every link of a quote that could still hold a payment we haven't seen.
export async function syncQuotePayLinks(quoteId: number): Promise<number> {
  const cfg = cashfreeConfig()
  if (!cfg) return 0
  await quotePayTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM sales_quote_pay_links
     WHERE quote_id = $1 AND env = $2 AND (status IN ('ACTIVE', 'PARTIALLY_PAID') OR checked_at IS NULL) ORDER BY id`, [quoteId, cfg.env])
  let recorded = 0
  for (const r of rows) recorded += await syncQuotePayLink(r.link_id, cfg)
  return recorded
}

// Daily, from the billing cron: catches any payment whose webhook never arrived, and applies any payment still waiting
// for a plan bill that now exists.
export async function syncOpenQuotePayLinks(): Promise<{ checked: number; recorded: number; applied: number; failed: number }> {
  const cfg = cashfreeConfig()
  if (!cfg) return { checked: 0, recorded: 0, applied: 0, failed: 0 }
  await quotePayTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM sales_quote_pay_links
     WHERE env = $1 AND (status IN ('ACTIVE', 'PARTIALLY_PAID') OR checked_at IS NULL) ORDER BY id LIMIT 300`, [cfg.env])
  let recorded = 0, applied = 0, failed = 0
  for (const r of rows) {
    try { recorded += await syncQuotePayLink(r.link_id, cfg) } catch (err) { failed++; console.error('[quotePayLinks] sync failed', r.link_id, err) }
  }
  const { rows: waiting } = await pool.query<{ quote_id: number }>(
    `SELECT DISTINCT o.quote_id FROM sales_quote_pay_orders o JOIN sales_quotes q ON q.id = o.quote_id
     WHERE o.applied_at IS NULL AND q.school_id IS NOT NULL LIMIT 100`)
  for (const w of waiting) {
    try { applied += await applyQuotePayments(w.quote_id) } catch (err) { failed++; console.error('[quotePayLinks] apply failed', w.quote_id, err) }
  }
  return { checked: rows.length, recorded, applied, failed }
}

// When the quote changes, is marked lost or is deleted, its open link asks for the wrong thing: look at it, then close it.
export async function closeQuotePayLinks(quoteId: number): Promise<void> {
  const cfg = cashfreeConfig()
  if (!cfg) return
  await syncQuotePayLinks(quoteId)
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM sales_quote_pay_links WHERE quote_id = $1 AND env = $2 AND status = 'ACTIVE'`, [quoteId, cfg.env])
  for (const r of rows) {
    try {
      const link = await cancelLink(cfg, r.link_id)
      await pool.query(`UPDATE sales_quote_pay_links SET status = $2, checked_at = NOW() WHERE link_id = $1`, [r.link_id, link.link_status ?? 'CANCELLED'])
    } catch (err) {
      // Paid or expired in the meantime: the next sync records whatever happened.
      console.error('[quotePayLinks] cancel failed', r.link_id, err)
      await syncQuotePayLink(r.link_id, cfg).catch(e => console.error('[quotePayLinks] sync after cancel failed', r.link_id, e))
    }
  }
}

// ── Getting a link to pay ───────────────────────────────────────────────────

async function paidOnQuote(db: Pick<PoolClient, 'query'>, quoteId: number): Promise<number> {
  const { rows: [r] } = await db.query<{ paid: number }>(
    `SELECT COALESCE(SUM(amount), 0)::float8 AS paid FROM sales_quote_pay_orders WHERE quote_id = $1`, [quoteId])
  return r?.paid ?? 0
}

// The live link for what is left of the quote's first payment: reuses one that still fits, otherwise closes the old
// ones and makes a new one. null when online payment is off. Throws BillError when the quote can't be paid now.
export async function ensureQuotePayLink(quoteId: number, actor: string): Promise<PayLink | null> {
  const cfg = cashfreeConfig()
  if (!cfg) return null
  await quotePayTablesReady()
  await syncQuotePayLinks(quoteId) // a payment on an older link changes what is left

  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    // One link maker per quote at a time, so two clicks never make two live links.
    await c.query(`SELECT pg_advisory_xact_lock(657, $1)`, [quoteId])
    const { rows: [q] } = await c.query<QuoteRow>(`SELECT ${QUOTE_COLS} FROM sales_quotes WHERE id = $1 FOR UPDATE`, [quoteId])
    if (!q) throw new BillError('Quote not found', 404)
    const block = quotePayBlock({ status: q.status, needsApproval: !!q.totals.needsApproval, planSetAt: q.plan_set_at ? q.plan_set_at.toISOString() : null, contactPhone: q.contact_phone })
    if (block) throw new BillError(block, 409)
    const left = quotePayLeft(q.totals.firstBill, await paidOnQuote(c, quoteId))
    if (left <= 0) throw new BillError('The first payment for this quote is already paid', 409)

    const { rows: [reuse] } = await c.query<{ link_url: string; expires_at: Date }>(
      `SELECT link_url, expires_at FROM sales_quote_pay_links
       WHERE quote_id = $1 AND env = $2 AND status = 'ACTIVE' AND amount = $3 AND expires_at > NOW() + make_interval(days => $4)
       ORDER BY id DESC LIMIT 1`, [quoteId, cfg.env, left, REUSE_MARGIN_DAYS])
    if (reuse) { await c.query('COMMIT'); return { url: reuse.link_url, amount: left, expiresAt: new Date(reuse.expires_at).toISOString() } }

    // Close older live links first, so only one amount can ever be paid.
    const { rows: old } = await c.query<{ link_id: string }>(
      `SELECT link_id FROM sales_quote_pay_links WHERE quote_id = $1 AND env = $2 AND status = 'ACTIVE'`, [quoteId, cfg.env])
    for (const o of old) {
      try {
        const done = await cancelLink(cfg, o.link_id)
        await c.query(`UPDATE sales_quote_pay_links SET status = $2, checked_at = NOW() WHERE link_id = $1`, [o.link_id, done.link_status ?? 'CANCELLED'])
      } catch (err) {
        // It may have just been paid: don't risk a second live link.
        console.error('[quotePayLinks] could not close old link', o.link_id, err)
        throw new BillError('The previous pay link for this quote is still open. Try again in a minute.', 409)
      }
    }

    const number = numberOf(q)
    const linkId = `wlyl-quote-${quoteId}-${randomBytes(5).toString('hex')}`
    const expiresAt = quoteLinkExpiry(q.valid_until)
    const link = await createLink(cfg, {
      linkId, amount: left, purpose: `WLYL quote ${number}: first payment for ${q.school_name}`,
      customer: { name: q.contact_name || q.school_name, phone: q.contact_phone, email: q.contact_email || null },
      expiresAt, notifyUrl: notifyUrl(), returnUrl: payReturnUrl(linkId),
      notes: { quote_id: String(quoteId), quote_number: number },
    })
    await c.query(
      `INSERT INTO sales_quote_pay_links (quote_id, link_id, cf_link_id, link_url, amount, env, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [quoteId, linkId, link.cf_link_id != null ? String(link.cf_link_id) : null, link.link_url, left, cfg.env,
       link.link_status || 'ACTIVE', expiresAt.toISOString(), actor])
    await c.query('COMMIT')
    return { url: link.link_url, amount: left, expiresAt: expiresAt.toISOString() }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

// ── What the quote page shows ───────────────────────────────────────────────

export type QuotePayment = {
  orderId: string; cfOrderId: string | null; amount: number; paidAt: string
  appliedAt: string | null; applied: number; credited: number; billNumber: string | null
}
export type QuotePayState = {
  payOnline: boolean       // WLYL's Cashfree keys are set
  mode: 'test' | 'live' | null
  firstBill: number; paid: number; left: number
  link: PayLink | null     // the live link for what is left, if one was made and still works
  payments: QuotePayment[]
}

export async function quotePayState(quoteId: number, firstBill: number): Promise<QuotePayState> {
  const cfg = cashfreeConfig()
  await quotePayTablesReady()
  const { rows } = await pool.query<{ order_id: string; cf_order_id: string | null; amount: number; recorded_at: Date; applied_at: Date | null; applied: number; credited: number | null; bill_number: string | null }>(
    `SELECT o.order_id, o.cf_order_id, o.amount::float8 AS amount, o.recorded_at, o.applied_at, o.applied::float8 AS applied,
            -a.amount::float8 AS credited, i.invoice_number AS bill_number
     FROM sales_quote_pay_orders o
     LEFT JOIN billing_adjustments a ON a.id = o.adjustment_id
     LEFT JOIN saas_invoices i ON i.id = o.invoice_id
     WHERE o.quote_id = $1 ORDER BY o.recorded_at`, [quoteId])
  const payments: QuotePayment[] = rows.map(r => ({
    orderId: r.order_id, cfOrderId: r.cf_order_id, amount: r.amount, paidAt: new Date(r.recorded_at).toISOString(),
    appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null, applied: r.applied, credited: r.credited ?? 0, billNumber: r.bill_number,
  }))
  const paid = payments.reduce((s, p) => s + paise(p.amount), 0) / 100
  const left = quotePayLeft(firstBill, paid)
  let link: PayLink | null = null
  if (cfg && left > 0) {
    const { rows: [l] } = await pool.query<{ link_url: string; expires_at: Date }>(
      `SELECT link_url, expires_at FROM sales_quote_pay_links
       WHERE quote_id = $1 AND env = $2 AND status = 'ACTIVE' AND amount = $3 AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`, [quoteId, cfg.env, left])
    if (l) link = { url: l.link_url, amount: left, expiresAt: new Date(l.expires_at).toISOString() }
  }
  return { payOnline: !!cfg, mode: cfg ? (cfg.env === 'production' ? 'live' : 'test') : null, firstBill, paid, left, link, payments }
}

// For the page Cashfree sends the payer back to: look at the link, then say whether it is paid.
// Answers only paid / not yet and the amount, nothing about the school.
export async function quoteLinkOutcome(linkId: string): Promise<{ found: boolean; paid: boolean; amount: number | null }> {
  if (!QUOTE_LINK_ID.test(linkId) || !cashfreeConfig()) return { found: false, paid: false, amount: null }
  await quotePayTablesReady()
  if (!(await linkRow(linkId))) return { found: false, paid: false, amount: null }
  await syncQuotePayLink(linkId).catch(err => console.error('[quotePayLinks] return sync failed', linkId, err))
  const { rows: [r] } = await pool.query<{ paid: boolean; amount: number }>(
    `SELECT EXISTS (SELECT 1 FROM sales_quote_pay_orders o WHERE o.link_id = l.link_id) AS paid, l.amount::float8 AS amount
     FROM sales_quote_pay_links l WHERE l.link_id = $1`, [linkId])
  return { found: true, paid: !!r?.paid, amount: r?.amount ?? null }
}
