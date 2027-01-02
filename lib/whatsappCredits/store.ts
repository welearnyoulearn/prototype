// WhatsApp credits (#696): prices, each school's balance and its ledger, and buying credits with a Cashfree link.
//
// A school buys credits from WLYL and spends them sending approved WhatsApp templates. Every change to a balance is a
// ledger row written in the same transaction as the balance, and a balance can never go below zero. Buying works like
// paying a WLYL bill (#650): a payment link on WLYL's own Cashfree account, and what we believe about a payment always
// comes from Cashfree's API (the link and its paid orders), never from a webhook body or a browser. Each paid order
// is recorded once (wa_recharge_orders), so repeated webhooks and syncs add credits once.
import { randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import pool from '../db'
import { ensureWhatsappCreditSchema } from './schema'
import { billPayer, notifyUrl, payReturnUrl, type PayLink } from '../billPayLinks'
import { cashfreeConfig, createLink, getLink, getPaidLinkOrders, type CashfreeConfig, type CashfreeLinkOrder } from '../cashfree'
import { WA_LINK_ID } from '../cashfreeWebhook'
import { paise, rechargeProblem, rechargeQuote, type CreditSettings } from './rules'

const LINK_DAYS = 7
const REUSE_MARGIN_HOURS = 24

export class CreditError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

// The tables exist after the next schema run; this covers a database one build behind, once per server.
let schemaReady: Promise<void> | null = null
export const waTablesReady = () => (schemaReady ??= ensureWhatsappCreditSchema(pool).catch(err => { schemaReady = null; throw err }))

type Db = Pick<PoolClient, 'query'>

// ── Settings ────────────────────────────────────────────────────────────────

export type FullCreditSettings = CreditSettings & {
  metaCostUtility: number; metaCostMarketing: number; lowBalanceCredits: number; salesOpen: boolean
  updatedBy: string | null; updatedAt: string
}

type SettingsRow = {
  price_per_credit: number; gst_percent: number; credits_utility: number; credits_marketing: number
  meta_cost_utility: number; meta_cost_marketing: number; min_recharge_credits: number; max_recharge_credits: number
  low_balance_credits: number; packs: { credits: number; bonus: number }[]; sales_open: boolean; updated_by: string | null; updated_at: Date
}

export async function getCreditSettings(db: Db = pool): Promise<FullCreditSettings> {
  await waTablesReady()
  const { rows: [s] } = await db.query<SettingsRow>(
    `SELECT price_per_credit::float8 AS price_per_credit, gst_percent::float8 AS gst_percent, credits_utility, credits_marketing,
            meta_cost_utility::float8 AS meta_cost_utility, meta_cost_marketing::float8 AS meta_cost_marketing,
            min_recharge_credits, max_recharge_credits, low_balance_credits, packs, sales_open, updated_by, updated_at
     FROM wa_credit_settings WHERE id = 1`)
  if (!s) throw new Error('wa_credit_settings has no row')
  return {
    pricePerCredit: s.price_per_credit, gstPercent: s.gst_percent, creditsUtility: s.credits_utility, creditsMarketing: s.credits_marketing,
    metaCostUtility: s.meta_cost_utility, metaCostMarketing: s.meta_cost_marketing,
    minRechargeCredits: s.min_recharge_credits, maxRechargeCredits: s.max_recharge_credits, lowBalanceCredits: s.low_balance_credits,
    packs: Array.isArray(s.packs) ? s.packs : [], salesOpen: s.sales_open, updatedBy: s.updated_by, updatedAt: s.updated_at.toISOString(),
  }
}

export type SettingsInput = Omit<FullCreditSettings, 'updatedBy' | 'updatedAt'>

export async function saveCreditSettings(input: SettingsInput, actor: { id: number | null; email: string | null; name: string }): Promise<FullCreditSettings> {
  await waTablesReady()
  const before = await getCreditSettings()
  await pool.query(
    `UPDATE wa_credit_settings SET price_per_credit = $1, gst_percent = $2, credits_utility = $3, credits_marketing = $4,
       meta_cost_utility = $5, meta_cost_marketing = $6, min_recharge_credits = $7, max_recharge_credits = $8,
       low_balance_credits = $9, packs = $10, sales_open = $11, updated_by = $12, updated_at = NOW() WHERE id = 1`,
    [input.pricePerCredit, input.gstPercent, input.creditsUtility, input.creditsMarketing, input.metaCostUtility, input.metaCostMarketing,
     input.minRechargeCredits, input.maxRechargeCredits, input.lowBalanceCredits, JSON.stringify(input.packs), input.salesOpen, actor.name])
  await audit(actor, 'whatsapp_credit_settings', 'wa_credit_settings', 1, 'WhatsApp credit prices', { before, after: input })
  return getCreditSettings()
}

async function audit(actor: { id: number | null; email: string | null }, action: string, entityType: string, entityId: number | null, entityName: string | null, details: unknown, db: Db = pool) {
  await db.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [actor.id, actor.email, action, entityType, entityId, entityName, JSON.stringify(details)])
}

// ── Balance and ledger ──────────────────────────────────────────────────────

export async function walletBalance(schoolId: number, db: Db = pool): Promise<number> {
  await waTablesReady()
  const { rows: [w] } = await db.query<{ balance: number }>(`SELECT balance FROM wa_wallets WHERE school_id = $1`, [schoolId])
  return w?.balance ?? 0
}

export type LedgerKind = 'recharge' | 'bonus' | 'send' | 'refund' | 'adjust'

// Adds (or with a negative delta, takes) credits inside the caller's transaction. Locks the school's balance row first,
// so two sends can never both spend the same credits. Throws CreditError when there are not enough credits.
export async function moveCredits(c: PoolClient, schoolId: number, delta: number, kind: LedgerKind,
  ref: { rechargeId?: number | null; campaignId?: number | null; note?: string | null; by: string }): Promise<number> {
  if (!Number.isInteger(delta) || delta === 0) throw new Error(`moveCredits: bad delta ${delta}`)
  await c.query(`INSERT INTO wa_wallets (school_id) VALUES ($1) ON CONFLICT (school_id) DO NOTHING`, [schoolId])
  const { rows: [w] } = await c.query<{ balance: number }>(`SELECT balance FROM wa_wallets WHERE school_id = $1 FOR UPDATE`, [schoolId])
  const after = (w?.balance ?? 0) + delta
  if (after < 0) throw new CreditError(`Not enough WhatsApp credits: this needs ${-delta} and the balance is ${w?.balance ?? 0}. Recharge first.`, 402)
  await c.query(`UPDATE wa_wallets SET balance = $2, updated_at = NOW() WHERE school_id = $1`, [schoolId, after])
  await c.query(
    `INSERT INTO wa_credit_ledger (school_id, delta, balance_after, kind, recharge_id, campaign_id, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [schoolId, delta, after, kind, ref.rechargeId ?? null, ref.campaignId ?? null, ref.note ?? null, ref.by])
  return after
}

export type LedgerEntry = { id: number; delta: number; balanceAfter: number; kind: LedgerKind; note: string | null; campaignId: number | null; rechargeId: number | null; by: string; at: string }

export async function ledger(schoolId: number, limit = 50): Promise<LedgerEntry[]> {
  await waTablesReady()
  const { rows } = await pool.query<{ id: string; delta: number; balance_after: number; kind: LedgerKind; note: string | null; campaign_id: number | null; recharge_id: number | null; created_by: string; created_at: Date }>(
    `SELECT id, delta, balance_after, kind, note, campaign_id, recharge_id, created_by, created_at FROM wa_credit_ledger
     WHERE school_id = $1 ORDER BY id DESC LIMIT $2`, [schoolId, limit])
  return rows.map(r => ({ id: Number(r.id), delta: r.delta, balanceAfter: r.balance_after, kind: r.kind, note: r.note, campaignId: r.campaign_id, rechargeId: r.recharge_id, by: r.created_by, at: r.created_at.toISOString() }))
}

// A WLYL admin gives or takes credits by hand, always with a reason.
export async function adjustCredits(schoolId: number, delta: number, note: string, actor: { id: number | null; email: string | null; name: string }): Promise<number> {
  await waTablesReady()
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const balance = await moveCredits(c, schoolId, delta, delta > 0 ? 'bonus' : 'adjust', { note, by: actor.name })
    await audit(actor, 'whatsapp_credits_adjusted', 'school', schoolId, null, { delta, note, balance }, c)
    await c.query('COMMIT')
    return balance
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// ── Recharges ───────────────────────────────────────────────────────────────

export type Recharge = {
  id: number; schoolId: number; schoolName?: string; credits: number; bonus: number; amount: number; gst: number; total: number
  mode: 'online' | 'manual'; status: 'pending' | 'paid' | 'cancelled'; paymentRef: string | null; by: string; at: string; paidAt: string | null
}
type RechargeRow = {
  id: number; school_id: number; school_name?: string; credits: number; bonus_credits: number; amount: number; gst_amount: number; total_amount: number
  mode: 'online' | 'manual'; status: 'pending' | 'paid' | 'cancelled'; payment_ref: string | null; created_by: string; created_at: Date; paid_at: Date | null
}
const RECHARGE_COLS = `r.id, r.school_id, r.credits, r.bonus_credits, r.amount::float8 AS amount, r.gst_amount::float8 AS gst_amount,
  r.total_amount::float8 AS total_amount, r.mode, r.status, r.payment_ref, r.created_by, r.created_at, r.paid_at`
const toRecharge = (r: RechargeRow): Recharge => ({
  id: r.id, schoolId: r.school_id, schoolName: r.school_name, credits: r.credits, bonus: r.bonus_credits, amount: r.amount, gst: r.gst_amount,
  total: r.total_amount, mode: r.mode, status: r.status, paymentRef: r.payment_ref, by: r.created_by, at: r.created_at.toISOString(),
  paidAt: r.paid_at ? r.paid_at.toISOString() : null,
})

export async function schoolRecharges(schoolId: number, limit = 30): Promise<Recharge[]> {
  await waTablesReady()
  const { rows } = await pool.query<RechargeRow>(
    `SELECT ${RECHARGE_COLS} FROM wa_recharges r WHERE r.school_id = $1 AND r.status <> 'cancelled' ORDER BY r.id DESC LIMIT $2`, [schoolId, limit])
  return rows.map(toRecharge)
}

export async function allRecharges(limit = 200): Promise<Recharge[]> {
  await waTablesReady()
  const { rows } = await pool.query<RechargeRow>(
    `SELECT ${RECHARGE_COLS}, s.name AS school_name FROM wa_recharges r JOIN schools s ON s.id = r.school_id
     WHERE r.status = 'paid' OR r.created_at > NOW() - INTERVAL '30 days' ORDER BY r.id DESC LIMIT $1`, [limit])
  return rows.map(toRecharge)
}

// Adds a paid recharge's credits (and any bonus) once. Call inside a transaction holding the recharge row lock.
async function creditRecharge(c: PoolClient, r: { id: number; school_id: number; credits: number; bonus_credits: number }, by: string): Promise<number> {
  let balance = await moveCredits(c, r.school_id, r.credits, 'recharge', { rechargeId: r.id, note: `Recharge #${r.id}`, by })
  if (r.bonus_credits > 0) balance = await moveCredits(c, r.school_id, r.bonus_credits, 'bonus', { rechargeId: r.id, note: `Bonus on recharge #${r.id}`, by })
  return balance
}

// A WLYL admin records credits paid for another way (bank transfer, cheque), at today's price unless told otherwise.
export async function recordManualRecharge(schoolId: number, input: { credits: number; bonus: number; totalPaid: number; paymentRef: string; note: string | null },
  actor: { id: number | null; email: string | null; name: string }): Promise<Recharge> {
  const s = await getCreditSettings()
  const q = rechargeQuote(input.credits, s)
  const total = paise(input.totalPaid)
  // The amount actually paid is what counts: split it back into price and GST at today's GST rate.
  const base = Math.round(total * 100 / (100 + s.gstPercent))
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [r] } = await c.query<RechargeRow>(
      `INSERT INTO wa_recharges (school_id, credits, bonus_credits, price_per_credit, gst_percent, amount, gst_amount, total_amount, mode, status, payment_ref, created_by, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'manual', 'paid', $9, $10, NOW())
       RETURNING id, school_id, credits, bonus_credits, amount::float8 AS amount, gst_amount::float8 AS gst_amount, total_amount::float8 AS total_amount,
                 mode, status, payment_ref, created_by, created_at, paid_at`,
      [schoolId, q.credits, input.bonus, input.credits > 0 ? base / 100 / input.credits : 0, s.gstPercent, base / 100, (total - base) / 100, total / 100,
       input.paymentRef, actor.name])
    await creditRecharge(c, r, actor.name)
    await audit(actor, 'whatsapp_recharge_manual', 'school', schoolId, null, { recharge_id: r.id, ...input }, c)
    await c.query('COMMIT')
    return toRecharge(r)
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

type LinkRow = { link_id: string; recharge_id: number; school_id: number; env: string }

// Records one paid Cashfree order. The credits go in once the recharge's full price has been paid. Returns false when
// this order was already recorded.
export async function recordRechargeOrder(link: Pick<LinkRow, 'link_id' | 'recharge_id' | 'school_id'>, order: Pick<CashfreeLinkOrder, 'order_id' | 'order_amount'> & Partial<Pick<CashfreeLinkOrder, 'cf_order_id'>>): Promise<boolean> {
  const amount = paise(order.order_amount)
  if (!order.order_id || !(amount > 0)) return false
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const claimed = await c.query(
      `INSERT INTO wa_recharge_orders (order_id, link_id, recharge_id, cf_order_id, amount) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
      [order.order_id, link.link_id, link.recharge_id, order.cf_order_id != null ? String(order.cf_order_id) : null, amount / 100])
    if (!claimed.rowCount) { await c.query('ROLLBACK'); return false }
    const { rows: [r] } = await c.query<{ id: number; school_id: number; credits: number; bonus_credits: number; total_amount: number; status: string }>(
      `SELECT id, school_id, credits, bonus_credits, total_amount::float8 AS total_amount, status FROM wa_recharges WHERE id = $1 FOR UPDATE`, [link.recharge_id])
    const { rows: [paid] } = await c.query<{ paid: number }>(
      `SELECT COALESCE(SUM(amount), 0)::float8 AS paid FROM wa_recharge_orders WHERE recharge_id = $1`, [link.recharge_id])
    let credited = false
    // A cancelled recharge that still got paid gets its credits too: the money arrived.
    if (r && r.status !== 'paid' && paise(paid.paid) >= paise(r.total_amount)) {
      await creditRecharge(c, r, 'Cashfree')
      await c.query(`UPDATE wa_recharges SET status = 'paid', paid_at = NOW(), payment_ref = $2 WHERE id = $1`, [r.id, order.cf_order_id != null ? String(order.cf_order_id) : order.order_id])
      credited = true
    }
    await audit({ id: null, email: null }, 'cashfree_whatsapp_recharge', 'school', link.school_id, null,
      { recharge_id: link.recharge_id, order_id: order.order_id, cf_order_id: order.cf_order_id ?? null, link_id: link.link_id, amount: amount / 100, credited }, c)
    await c.query('COMMIT')
    return true
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

async function linkRow(linkId: string): Promise<LinkRow | null> {
  const { rows: [row] } = await pool.query<LinkRow>(`SELECT link_id, recharge_id, school_id, env FROM wa_recharge_links WHERE link_id = $1`, [linkId])
  return row ?? null
}

// Reads one link and its paid orders from Cashfree and records any payment not yet recorded. Returns how many new
// payments were recorded. A link made in the other Cashfree mode (test or live) is left alone.
export async function syncRechargeLink(linkId: string, cfg: CashfreeConfig | null = cashfreeConfig()): Promise<number> {
  if (!cfg || !WA_LINK_ID.test(linkId)) return 0
  await waTablesReady()
  const row = await linkRow(linkId)
  if (!row || row.env !== cfg.env) return 0
  const link = await getLink(cfg, linkId)
  let recorded = 0
  if (paise(link.link_amount_paid ?? 0) > 0) {
    for (const order of await getPaidLinkOrders(cfg, linkId)) {
      if (order.order_status !== 'PAID') continue
      if (await recordRechargeOrder(row, order)) recorded++
    }
  }
  await pool.query(`UPDATE wa_recharge_links SET status = $2, amount_paid = $3, checked_at = NOW() WHERE link_id = $1`,
    [linkId, link.link_status, link.link_amount_paid ?? 0])
  // A link that ran out unpaid leaves its recharge as a dead end: close it so the school's list stays clean.
  if (link.link_status === 'EXPIRED' || link.link_status === 'CANCELLED') {
    await pool.query(
      `UPDATE wa_recharges r SET status = 'cancelled' WHERE r.id = $1 AND r.status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM wa_recharge_links l WHERE l.recharge_id = r.id AND l.status IN ('ACTIVE', 'PARTIALLY_PAID'))`, [row.recharge_id])
  }
  return recorded
}

// Daily, from the billing cron: catches any payment whose webhook never arrived.
export async function syncOpenRechargeLinks(): Promise<{ checked: number; recorded: number; failed: number }> {
  const cfg = cashfreeConfig()
  if (!cfg) return { checked: 0, recorded: 0, failed: 0 }
  await waTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM wa_recharge_links WHERE env = $1 AND (status IN ('ACTIVE', 'PARTIALLY_PAID') OR checked_at IS NULL) ORDER BY id LIMIT 300`, [cfg.env])
  let recorded = 0, failed = 0
  for (const r of rows) {
    try { recorded += await syncRechargeLink(r.link_id, cfg) } catch (err) { failed++; console.error('[whatsappCredits] sync failed', r.link_id, err) }
  }
  return { checked: rows.length, recorded, failed }
}

// Starts buying `credits`: a recharge at today's price and its Cashfree link. Reuses the school's open link for the
// same number of credits if it has a day or more left. null when online payment is off.
export async function startRecharge(schoolId: number, credits: number, actor: string): Promise<{ link: PayLink; recharge: Recharge } | null> {
  const cfg = cashfreeConfig()
  if (!cfg) return null
  const s = await getCreditSettings()
  if (!s.salesOpen) throw new CreditError('WLYL has paused WhatsApp credit sales for now. Ask your WLYL contact.', 409)
  const problem = rechargeProblem(credits, s)
  if (problem) throw new CreditError(problem)
  const q = rechargeQuote(credits, s)

  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    // One link maker per school at a time, so a double click never makes two links.
    await c.query(`SELECT pg_advisory_xact_lock(696, $1)`, [schoolId])
    const { rows: [reuse] } = await c.query<RechargeRow & { link_url: string; expires_at: Date }>(
      `SELECT ${RECHARGE_COLS}, l.link_url, l.expires_at FROM wa_recharges r JOIN wa_recharge_links l ON l.recharge_id = r.id
       WHERE r.school_id = $1 AND r.status = 'pending' AND r.credits = $2 AND r.total_amount = $3 AND l.env = $4 AND l.status = 'ACTIVE'
         AND l.expires_at > NOW() + make_interval(hours => $5)
       ORDER BY l.id DESC LIMIT 1`, [schoolId, credits, q.totalPaise / 100, cfg.env, REUSE_MARGIN_HOURS])
    if (reuse) {
      await c.query('COMMIT')
      return { link: { url: reuse.link_url, amount: reuse.total_amount, expiresAt: reuse.expires_at.toISOString() }, recharge: toRecharge(reuse) }
    }
    const payer = await billPayer(schoolId, c)
    if (!payer) throw new CreditError('Add a mobile number for the school’s accountant or the school itself in Settings first: Cashfree needs one to take a payment.', 409)
    const { rows: [r] } = await c.query<RechargeRow>(
      `INSERT INTO wa_recharges AS r (school_id, credits, bonus_credits, price_per_credit, gst_percent, amount, gst_amount, total_amount, mode, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'online', 'pending', $9) RETURNING ${RECHARGE_COLS}`,
      [schoolId, q.credits, q.bonus, s.pricePerCredit, s.gstPercent, q.basePaise / 100, q.gstPaise / 100, q.totalPaise / 100, actor])
    const linkId = `wlyl-wa-${r.id}-${randomBytes(5).toString('hex')}`
    const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000)
    const link = await createLink(cfg, {
      linkId, amount: q.totalPaise / 100, purpose: `WLYL WhatsApp credits: ${credits.toLocaleString('en-IN')}${q.bonus ? ` + ${q.bonus.toLocaleString('en-IN')} bonus` : ''}`,
      customer: payer, expiresAt, notifyUrl: notifyUrl(), returnUrl: payReturnUrl(linkId),
      notes: { recharge_id: String(r.id), school_id: String(schoolId), credits: String(credits) },
    })
    await c.query(
      `INSERT INTO wa_recharge_links (recharge_id, school_id, link_id, cf_link_id, link_url, amount, env, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [r.id, schoolId, linkId, link.cf_link_id != null ? String(link.cf_link_id) : null, link.link_url, q.totalPaise / 100, cfg.env,
       link.link_status || 'ACTIVE', expiresAt.toISOString(), actor])
    await c.query('COMMIT')
    return { link: { url: link.link_url, amount: q.totalPaise / 100, expiresAt: expiresAt.toISOString() }, recharge: toRecharge(r) }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// For the page Cashfree sends the payer back to: look at the link, then say whether it is paid.
export async function rechargeLinkOutcome(linkId: string): Promise<{ found: boolean; paid: boolean; amount: number | null }> {
  if (!WA_LINK_ID.test(linkId) || !cashfreeConfig()) return { found: false, paid: false, amount: null }
  await waTablesReady()
  if (!await linkRow(linkId)) return { found: false, paid: false, amount: null }
  await syncRechargeLink(linkId).catch(err => console.error('[whatsappCredits] return sync failed', linkId, err))
  const { rows: [r] } = await pool.query<{ paid: boolean; amount: number }>(
    `SELECT EXISTS (SELECT 1 FROM wa_recharge_orders o WHERE o.link_id = l.link_id) AS paid, l.amount::float8 AS amount
     FROM wa_recharge_links l WHERE l.link_id = $1`, [linkId])
  return { found: true, paid: !!r?.paid, amount: r?.amount ?? null }
}

// Checks a school's open links with Cashfree (so a payment the webhook hasn't brought yet still shows).
export async function syncSchoolRechargeLinks(schoolId: number): Promise<number> {
  const cfg = cashfreeConfig()
  if (!cfg) return 0
  await waTablesReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM wa_recharge_links WHERE school_id = $1 AND env = $2 AND status IN ('ACTIVE', 'PARTIALLY_PAID') ORDER BY id DESC LIMIT 5`, [schoolId, cfg.env])
  let recorded = 0
  for (const r of rows) recorded += await syncRechargeLink(r.link_id, cfg).catch(err => { console.error('[whatsappCredits] sync failed', r.link_id, err); return 0 })
  return recorded
}
