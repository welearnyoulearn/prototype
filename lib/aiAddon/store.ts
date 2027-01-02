// AI add-on (#697): a parent buys the AI tutor for one child, paid to WLYL's own Cashfree account.
//
// What we believe about a payment always comes from Cashfree's API (the link and its paid orders), never from a
// webhook body or a browser. An order turns paid once (status <> 'paid' → 'paid' in one transaction), so repeated
// webhooks, returns and syncs are harmless. Each paid order adds its days to the child's add-on.
import { randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import pool from '../db'
import { ensureAiAddonSchema } from './schema'
import { notifyUrl, payReturnUrl, type PayLink } from '../billPayLinks'
import { cashfreeConfig, createLink, getLink, getPaidLinkOrders, type CashfreeConfig } from '../cashfree'
import { AI_LINK_ID } from '../cashfreeWebhook'
import { CAP_PERIODS, effectiveTier, extendUntil, gstInside, periodEnds, periodKey, purchaseProblem, type AddonSettings, type AiTier, type CapPeriod } from './rules'

const LINK_HOURS = 48
const REUSE_MARGIN_HOURS = 6
const paise = (n: number) => Math.round(n * 100)

type Db = Pool | PoolClient

export class AddonError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

let schemaReady: Promise<void> | null = null
export const aiAddonReady = () => (schemaReady ??= ensureAiAddonSchema(pool).catch(err => { schemaReady = null; throw err }))

// ── Settings ────────────────────────────────────────────────────────────────

export type FullAddonSettings = AddonSettings & { updatedBy: string | null; updatedAt: string }

export async function getAddonSettings(db: Db = pool): Promise<FullAddonSettings> {
  await aiAddonReady()
  const { rows: [s] } = await db.query<{ price_rupees: number; gst_percent: number; days: number; question_cap: number; cap_period: string; sales_open: boolean; updated_by: string | null; updated_at: Date }>(
    `SELECT price_rupees::float8 AS price_rupees, gst_percent::float8 AS gst_percent, days, question_cap, cap_period, sales_open, updated_by, updated_at
     FROM ai_addon_settings WHERE id = 1`)
  if (!s) throw new Error('ai_addon_settings has no row')
  const capPeriod = (CAP_PERIODS as readonly string[]).includes(s.cap_period) ? s.cap_period as CapPeriod : 'month'
  return {
    priceRupees: s.price_rupees, gstPercent: s.gst_percent, days: s.days, questionCap: s.question_cap, capPeriod,
    salesOpen: s.sales_open, updatedBy: s.updated_by, updatedAt: s.updated_at.toISOString(),
  }
}

type Actor = { id: number | null; email: string | null; name: string }

export async function saveAddonSettings(input: AddonSettings, actor: Actor): Promise<FullAddonSettings> {
  const before = await getAddonSettings()
  await pool.query(
    `UPDATE ai_addon_settings SET price_rupees = $1, gst_percent = $2, days = $3, question_cap = $4, cap_period = $5,
       sales_open = $6, updated_by = $7, updated_at = NOW() WHERE id = 1`,
    [input.priceRupees, input.gstPercent, input.days, input.questionCap, input.capPeriod, input.salesOpen, actor.name])
  await audit(actor, 'ai_addon_settings', 'ai_addon_settings', 1, 'AI tutor add-on', { before, after: input })
  return getAddonSettings()
}

async function audit(actor: { id: number | null; email: string | null }, action: string, entityType: string, entityId: number | null, entityName: string | null, details: unknown, db: Db = pool) {
  await db.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [actor.id, actor.email, action, entityType, entityId, entityName, JSON.stringify(details)])
}

// ── Who has AI ──────────────────────────────────────────────────────────────

export async function schoolAiTier(schoolId: number, db: Db = pool): Promise<AiTier> {
  const { rows: [r] } = await db.query<{ tier: string }>(`SELECT tier FROM school_ai_access WHERE school_id = $1`, [schoolId])
  return r?.tier === 'ai_pro' || r?.tier === 'ai_basic' ? r.tier : 'none'
}

export async function schoolAllowsAddon(schoolId: number, db: Db = pool): Promise<boolean> {
  await aiAddonReady()
  const { rows: [r] } = await db.query<{ allowed: boolean }>(`SELECT allowed FROM ai_addon_school_rules WHERE school_id = $1`, [schoolId])
  return r ? r.allowed : true
}

export type StudentAi = {
  tier: AiTier
  source: 'school' | 'addon' | 'none'
  addon: { validUntil: string; cap: number; period: CapPeriod; used: number; resetsAt: string } | null
}

// The AI a student really has: the school's, or AI Pro while the child's own add-on runs (even when the school has none).
export async function studentAiAccess(schoolId: number, studentId: number, now = new Date()): Promise<StudentAi> {
  await aiAddonReady()
  const [tier, { rows: [a] }] = await Promise.all([
    schoolAiTier(schoolId),
    pool.query<{ valid_until: Date }>(`SELECT valid_until FROM student_ai_addons WHERE student_id = $1 AND school_id = $2 AND valid_until > $3`, [studentId, schoolId, now]),
  ])
  const eff = effectiveTier(tier, !!a)
  if (eff.source !== 'addon' || !a) return { ...eff, addon: null }
  const s = await getAddonSettings()
  const { rows: [u] } = await pool.query<{ questions: number }>(
    `SELECT questions FROM ai_addon_usage WHERE student_id = $1 AND period_key = $2`, [studentId, periodKey(now, s.capPeriod)])
  return {
    ...eff,
    addon: { validUntil: a.valid_until.toISOString(), cap: s.questionCap, period: s.capPeriod, used: u?.questions ?? 0, resetsAt: periodEnds(now, s.capPeriod).toISOString() },
  }
}

// One question against the child's add-on cap, taken before the model is called so parallel requests can't all pass.
// Returns the period it was counted in (to give it back if no answer comes), or null when the cap is used up.
export async function reserveAddonQuestion(studentId: number, now = new Date()): Promise<{ period: string; cap: number; capPeriod: CapPeriod; resetsAt: string } | null> {
  const s = await getAddonSettings()
  const period = periodKey(now, s.capPeriod)
  const { rowCount } = await pool.query(
    `INSERT INTO ai_addon_usage (student_id, period_key, questions) VALUES ($1, $2, 1)
     ON CONFLICT (student_id, period_key) DO UPDATE SET questions = ai_addon_usage.questions + 1, updated_at = NOW()
     WHERE ai_addon_usage.questions < $3`,
    [studentId, period, s.questionCap])
  if (!rowCount) return null
  return { period, cap: s.questionCap, capPeriod: s.capPeriod, resetsAt: periodEnds(now, s.capPeriod).toISOString() }
}

export async function releaseAddonQuestion(studentId: number, period: string): Promise<void> {
  await pool.query(`UPDATE ai_addon_usage SET questions = GREATEST(questions - 1, 0), updated_at = NOW() WHERE student_id = $1 AND period_key = $2`, [studentId, period])
}

// ── Buying ──────────────────────────────────────────────────────────────────

type OrderRow = { id: number; student_id: number; school_id: number; amount: number; days: number; status: string; link_id: string | null; link_url: string | null; env: string | null; expires_at: Date | null }

const parentPhone = (raw: string | null | undefined) => {
  const d = (raw ?? '').replace(/\D/g, '').slice(-10)
  return d.length === 10 ? d : null
}

export type ParentAddonView = {
  studentName: string
  price: number
  days: number
  cap: number
  period: CapPeriod
  schoolTier: AiTier
  offered: boolean          // whether the parent portal shows AI Tutor for this child at all
  active: boolean
  validUntil: string | null
  used: number
  resetsAt: string | null
  problem: string | null   // why buying isn't possible right now
  payOnline: boolean
  openLink: PayLink | null  // a link already made and still good
  history: { id: number; amount: number; days: number; paidAt: string }[]
}

async function loadChild(parentId: number, schoolId: number, studentId: number, db: Db = pool) {
  const { rows: [c] } = await db.query<{ name: string }>(
    `SELECT s.name FROM student_parents sp JOIN students s ON s.id = sp.student_id
     WHERE sp.parent_id = $1 AND sp.student_id = $2 AND s.school_id = $3`, [parentId, studentId, schoolId])
  return c ?? null
}

export async function parentAddonView(parentId: number, schoolId: number, studentId: number, now = new Date()): Promise<ParentAddonView> {
  await aiAddonReady()
  const child = await loadChild(parentId, schoolId, studentId)
  if (!child) throw new AddonError('Student not found', 404)
  const [s, tier, allowed, access, { rows: [p] }, { rows: open }, { rows: paid }] = await Promise.all([
    getAddonSettings(), schoolAiTier(schoolId), schoolAllowsAddon(schoolId), studentAiAccess(schoolId, studentId, now),
    pool.query<{ phone: string | null }>(`SELECT phone FROM parents WHERE id = $1`, [parentId]),
    pool.query<{ link_url: string; amount: number; expires_at: Date }>(
      `SELECT link_url, amount::float8 AS amount, expires_at FROM ai_addon_orders
       WHERE student_id = $1 AND status = 'pending' AND link_url IS NOT NULL AND env = $2 AND expires_at > $3
       ORDER BY id DESC LIMIT 1`, [studentId, cashfreeConfig()?.env ?? '', new Date(now.getTime() + REUSE_MARGIN_HOURS * 3600_000)]),
    pool.query<{ id: number; amount: number; days: number; paid_at: Date }>(
      `SELECT id, amount::float8 AS amount, days, paid_at FROM ai_addon_orders WHERE student_id = $1 AND status = 'paid' ORDER BY paid_at DESC LIMIT 10`, [studentId]),
  ])
  const problem = purchaseProblem(s, { schoolAllows: allowed, schoolTier: tier, phoneOk: !!parentPhone(p?.phone) })
  const o = open[0]
  return {
    studentName: child.name, price: s.priceRupees, days: s.days, cap: s.questionCap, period: s.capPeriod, schoolTier: tier,
    offered: access.source === 'addon' || (s.salesOpen && s.priceRupees > 0 && allowed && tier !== 'ai_pro'),
    active: access.source === 'addon', validUntil: access.addon?.validUntil ?? null, used: access.addon?.used ?? 0, resetsAt: access.addon?.resetsAt ?? null,
    problem, payOnline: cashfreeConfig() !== null,
    openLink: o && o.amount === s.priceRupees ? { url: o.link_url, amount: o.amount, expiresAt: o.expires_at.toISOString() } : null,
    history: paid.map(h => ({ id: h.id, amount: h.amount, days: h.days, paidAt: h.paid_at.toISOString() })),
  }
}

// Makes (or reuses) a Cashfree link for one year of the add-on at today's price. Returns null when online payment is off.
export async function startAddonOrder(parentId: number, schoolId: number, studentId: number, now = new Date()): Promise<PayLink | null> {
  const cfg = cashfreeConfig()
  if (!cfg) return null
  await aiAddonReady()
  const c = await pool.connect()
  let order!: OrderRow
  let customer!: { name: string; phone: string; email: string | null }
  let studentName!: string
  try {
    await c.query('BEGIN')
    // One purchase at a time per child, so a double tap makes one link.
    await c.query(`SELECT pg_advisory_xact_lock(697, $1)`, [studentId])
    const child = await loadChild(parentId, schoolId, studentId, c)
    if (!child) throw new AddonError('Student not found', 404)
    studentName = child.name
    const s = await getAddonSettings(c)
    const { rows: [p] } = await c.query<{ name: string; phone: string | null; email: string | null }>(`SELECT name, phone, email FROM parents WHERE id = $1`, [parentId])
    const phone = parentPhone(p?.phone)
    const problem = purchaseProblem(s, { schoolAllows: await schoolAllowsAddon(schoolId, c), schoolTier: await schoolAiTier(schoolId, c), phoneOk: !!phone })
    if (problem) throw new AddonError(problem, 409)
    customer = { name: p.name, phone: phone as string, email: p.email?.trim() || null }

    const { rows: [reuse] } = await c.query<OrderRow>(
      `SELECT id, student_id, school_id, amount::float8 AS amount, days, status, link_id, link_url, env, expires_at FROM ai_addon_orders
       WHERE student_id = $1 AND status = 'pending' AND link_url IS NOT NULL AND env = $2 AND amount = $3 AND expires_at > $4
       ORDER BY id DESC LIMIT 1`, [studentId, cfg.env, s.priceRupees, new Date(now.getTime() + REUSE_MARGIN_HOURS * 3600_000)])
    if (reuse?.link_url && reuse.expires_at) {
      await c.query('COMMIT')
      return { url: reuse.link_url, amount: reuse.amount, expiresAt: reuse.expires_at.toISOString() }
    }
    const gst = gstInside(paise(s.priceRupees), s.gstPercent) / 100
    const { rows: [o] } = await c.query<OrderRow>(
      `INSERT INTO ai_addon_orders (student_id, school_id, parent_id, amount, gst_amount, days, env, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, student_id, school_id, amount::float8 AS amount, days, status, link_id, link_url, env, expires_at`,
      [studentId, schoolId, parentId, s.priceRupees, gst, s.days, cfg.env, new Date(now.getTime() + LINK_HOURS * 3600_000)])
    order = o
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }

  const linkId = `wlyl-ai-${order.id}-${randomBytes(5).toString('hex')}`
  try {
    const link = await createLink(cfg, {
      linkId, amount: order.amount,
      purpose: `WLYL AI tutor for ${studentName}, ${order.days} days`,
      customer, expiresAt: order.expires_at as Date, notifyUrl: notifyUrl(), returnUrl: payReturnUrl(linkId),
      notes: { kind: 'ai_addon', order_id: String(order.id), student_id: String(studentId), school_id: String(schoolId) },
    })
    await pool.query(`UPDATE ai_addon_orders SET link_id = $2, link_url = $3, updated_at = NOW() WHERE id = $1`, [order.id, linkId, link.link_url])
    return { url: link.link_url, amount: order.amount, expiresAt: (order.expires_at as Date).toISOString() }
  } catch (err) {
    // No link was made: the order can't be paid, so close it.
    await pool.query(`UPDATE ai_addon_orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND status = 'pending'`, [order.id]).catch(() => {})
    throw err
  }
}

// Turns an order paid once and adds its days to the child's add-on. False when it was already paid.
async function markPaid(orderId: number, cfOrderId: string | null, now = new Date()): Promise<boolean> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [o] } = await c.query<{ id: number; student_id: number; school_id: number; days: number; amount: number; link_id: string }>(
      `UPDATE ai_addon_orders SET status = 'paid', paid_at = NOW(), cf_order_id = $2, updated_at = NOW()
       WHERE id = $1 AND status <> 'paid' RETURNING id, student_id, school_id, days, amount::float8 AS amount, link_id`, [orderId, cfOrderId])
    if (!o) { await c.query('ROLLBACK'); return false }
    const { rows: [cur] } = await c.query<{ valid_until: Date }>(`SELECT valid_until FROM student_ai_addons WHERE student_id = $1 FOR UPDATE`, [o.student_id])
    const until = extendUntil(cur?.valid_until ?? null, now, o.days)
    await c.query(
      `INSERT INTO student_ai_addons (student_id, school_id, valid_until) VALUES ($1, $2, $3)
       ON CONFLICT (student_id) DO UPDATE SET school_id = EXCLUDED.school_id, valid_until = EXCLUDED.valid_until, updated_at = NOW()`,
      [o.student_id, o.school_id, until])
    await audit({ id: null, email: null }, 'cashfree_ai_addon', 'student', o.student_id, null,
      { order_id: o.id, link_id: o.link_id, cf_order_id: cfOrderId, amount: o.amount, days: o.days, valid_until: until.toISOString() }, c)
    await c.query('COMMIT')
    return true
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// Reads one link from Cashfree and records its payment if that hasn't happened yet. Returns 1 when newly recorded.
// A link made in the other Cashfree mode (test or live) is left alone.
export async function syncAddonLink(linkId: string, cfg: CashfreeConfig | null = cashfreeConfig()): Promise<number> {
  if (!cfg || !AI_LINK_ID.test(linkId)) return 0
  await aiAddonReady()
  const { rows: [o] } = await pool.query<{ id: number; amount: number; env: string | null; status: string }>(
    `SELECT id, amount::float8 AS amount, env, status FROM ai_addon_orders WHERE link_id = $1`, [linkId])
  if (!o || o.env !== cfg.env) return 0
  const link = await getLink(cfg, linkId)
  let recorded = 0
  if (paise(link.link_amount_paid ?? 0) >= paise(o.amount)) {
    const orders = (await getPaidLinkOrders(cfg, linkId)).filter(x => x.order_status === 'PAID')
    if (orders.reduce((n, x) => n + paise(x.order_amount), 0) >= paise(o.amount)) {
      const ref = orders[0]?.cf_order_id ?? orders[0]?.order_id
      if (await markPaid(o.id, ref != null ? String(ref) : null)) recorded = 1
    }
  } else if ((link.link_status === 'EXPIRED' || link.link_status === 'CANCELLED') && o.status === 'pending') {
    await pool.query(`UPDATE ai_addon_orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND status = 'pending'`, [o.id])
  }
  return recorded
}

// Daily, from the billing cron: catches any payment whose webhook never arrived.
export async function syncOpenAddonLinks(): Promise<{ checked: number; recorded: number; failed: number }> {
  const cfg = cashfreeConfig()
  if (!cfg) return { checked: 0, recorded: 0, failed: 0 }
  await aiAddonReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM ai_addon_orders WHERE env = $1 AND status = 'pending' AND link_id IS NOT NULL
       AND expires_at > NOW() - INTERVAL '3 days' ORDER BY id LIMIT 300`, [cfg.env])
  let recorded = 0, failed = 0
  for (const r of rows) {
    try { recorded += await syncAddonLink(r.link_id, cfg) } catch (err) { failed++; console.error('[aiAddon] sync failed', r.link_id, err) }
  }
  return { checked: rows.length, recorded, failed }
}

// For the page a payer lands on after paying, and the parent's "I've paid" check.
export async function addonLinkOutcome(linkId: string): Promise<{ found: boolean; paid: boolean; amount: number | null }> {
  if (!AI_LINK_ID.test(linkId) || !cashfreeConfig()) return { found: false, paid: false, amount: null }
  await aiAddonReady()
  const { rows: [before] } = await pool.query(`SELECT 1 FROM ai_addon_orders WHERE link_id = $1`, [linkId])
  if (!before) return { found: false, paid: false, amount: null }
  await syncAddonLink(linkId).catch(err => console.error('[aiAddon] return sync failed', linkId, err))
  const { rows: [r] } = await pool.query<{ status: string; amount: number }>(`SELECT status, amount::float8 AS amount FROM ai_addon_orders WHERE link_id = $1`, [linkId])
  return { found: true, paid: r?.status === 'paid', amount: r?.amount ?? null }
}

// Checks this child's open links with Cashfree, so a payment the webhook hasn't brought yet still shows.
export async function syncChildAddonLinks(studentId: number): Promise<number> {
  const cfg = cashfreeConfig()
  if (!cfg) return 0
  await aiAddonReady()
  const { rows } = await pool.query<{ link_id: string }>(
    `SELECT link_id FROM ai_addon_orders WHERE student_id = $1 AND env = $2 AND status = 'pending' AND link_id IS NOT NULL ORDER BY id DESC LIMIT 3`,
    [studentId, cfg.env])
  let n = 0
  for (const r of rows) n += await syncAddonLink(r.link_id, cfg)
  return n
}

// ── Platform ────────────────────────────────────────────────────────────────

export type AddonOverview = {
  settings: FullAddonSettings
  payOnline: boolean
  activeStudents: number
  takings: { monthAmount: number; monthOrders: number; allAmount: number; allOrders: number; gstAll: number }
  recent: { id: number; studentName: string; schoolName: string; amount: number; status: string; createdAt: string; paidAt: string | null }[]
  schools: { id: number; name: string; tier: AiTier; allowed: boolean; active: number }[]
}

export async function addonOverview(now = new Date()): Promise<AddonOverview> {
  await aiAddonReady()
  const monthStart = new Date(Date.UTC(new Date(now.getTime() + 330 * 60_000).getUTCFullYear(), new Date(now.getTime() + 330 * 60_000).getUTCMonth(), 1) - 330 * 60_000)
  const [settings, { rows: [active] }, { rows: [t] }, { rows: recent }, { rows: schools }] = await Promise.all([
    getAddonSettings(),
    pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM student_ai_addons WHERE valid_until > $1`, [now]),
    pool.query<{ month_amount: number; month_orders: number; all_amount: number; all_orders: number; gst_all: number }>(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE paid_at >= $1), 0)::float8 AS month_amount, COUNT(*) FILTER (WHERE paid_at >= $1)::int AS month_orders,
              COALESCE(SUM(amount), 0)::float8 AS all_amount, COUNT(*)::int AS all_orders, COALESCE(SUM(gst_amount), 0)::float8 AS gst_all
       FROM ai_addon_orders WHERE status = 'paid'`, [monthStart]),
    pool.query<{ id: number; student_name: string; school_name: string; amount: number; status: string; created_at: Date; paid_at: Date | null }>(
      `SELECT o.id, st.name AS student_name, sc.name AS school_name, o.amount::float8 AS amount, o.status, o.created_at, o.paid_at
       FROM ai_addon_orders o JOIN students st ON st.id = o.student_id JOIN schools sc ON sc.id = o.school_id
       WHERE o.status = 'paid' OR o.created_at > $1 - INTERVAL '14 days'
       ORDER BY COALESCE(o.paid_at, o.created_at) DESC LIMIT 50`, [now]),
    pool.query<{ id: number; name: string; tier: string | null; allowed: boolean | null; active: number }>(
      `SELECT sc.id, sc.name, a.tier, r.allowed,
              (SELECT COUNT(*)::int FROM student_ai_addons x WHERE x.school_id = sc.id AND x.valid_until > $1) AS active
       FROM schools sc LEFT JOIN school_ai_access a ON a.school_id = sc.id LEFT JOIN ai_addon_school_rules r ON r.school_id = sc.id
       ORDER BY sc.name LIMIT 1000`, [now]),
  ])
  return {
    settings, payOnline: cashfreeConfig() !== null, activeStudents: active?.n ?? 0,
    takings: { monthAmount: t.month_amount, monthOrders: t.month_orders, allAmount: t.all_amount, allOrders: t.all_orders, gstAll: t.gst_all },
    recent: recent.map(r => ({ id: r.id, studentName: r.student_name, schoolName: r.school_name, amount: r.amount, status: r.status, createdAt: r.created_at.toISOString(), paidAt: r.paid_at?.toISOString() ?? null })),
    schools: schools.map(s => ({ id: s.id, name: s.name, tier: s.tier === 'ai_pro' || s.tier === 'ai_basic' ? s.tier : 'none', allowed: s.allowed ?? true, active: s.active })),
  }
}

export async function setSchoolAllowed(schoolId: number, allowed: boolean, actor: Actor): Promise<void> {
  await aiAddonReady()
  const { rows: [s] } = await pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId])
  if (!s) throw new AddonError('School not found', 404)
  await pool.query(
    `INSERT INTO ai_addon_school_rules (school_id, allowed, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (school_id) DO UPDATE SET allowed = EXCLUDED.allowed, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [schoolId, allowed, actor.name])
  await audit(actor, 'ai_addon_school', 'school', schoolId, s.name, { allowed })
}
