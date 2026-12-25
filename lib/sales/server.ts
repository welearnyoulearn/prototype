// Database side of the Sales section (#597). Server only.
import pool from '@/lib/db'
import type { JWTPayload } from '@/lib/auth'
import { can } from '@/lib/staff/roles'
import { priceQuote, type QuoteInput, type QuotePlan, type QuoteTotals } from './calc'
import { readSettings, PAID_TIERS, type SalesSettings } from './settings'
import { quoteNumber, type Quote, type Actor } from './quotes'
import { salesSchemaReady } from './schema'

export const ready = () => salesSchemaReady(pool)

export async function loadSettings(): Promise<SalesSettings> {
  await ready()
  const { rows: [row] } = await pool.query<{ settings: unknown }>(`SELECT settings FROM sales_settings WHERE id = 1`)
  return readSettings(row?.settings)
}

/** Plans a quote can be for: paid, not retired, with both prices set. Prices are today's plan_pricing. */
export async function loadPlans(): Promise<QuotePlan[]> {
  const { rows } = await pool.query<{ tier: QuotePlan['tier']; name: string; monthly: number | null; yearly: number | null; staffLimit: number | null }>(
    `SELECT tier, display_name AS name, monthly_price::float8 AS monthly, yearly_price::float8 AS yearly, staff_limit AS "staffLimit"
     FROM plan_pricing WHERE tier = ANY($1) AND is_active ORDER BY sort_order, tier`, [[...PAID_TIERS]])
  return rows.filter(r => r.monthly != null && r.yearly != null).map(r => ({ ...r, monthly: r.monthly!, yearly: r.yearly! }))
}

export const QUOTE_SELECT = `
  SELECT q.id, q.school_name AS "schoolName", q.contact_name AS "contactName", q.contact_phone AS "contactPhone",
    q.contact_email AS "contactEmail", q.city, q.state_code AS "stateCode", q.board, q.approx_students AS "approxStudents", q.notes,
    q.tier, q.term, q.input, q.totals, q.discount_pct::float8 AS "discountPct", q.status, q.review_note AS "reviewNote",
    rv.full_name AS "reviewedByName", q.reviewed_at AS "reviewedAt", q.lost_reason AS "lostReason",
    q.valid_until::text AS "validUntil", q.sent_at AS "sentAt", q.closed_at AS "closedAt",
    q.school_id AS "schoolId", s.name AS "linkedSchoolName", q.plan_set_at AS "planSetAt",
    q.created_by AS "createdBy", COALESCE(NULLIF(TRIM(cb.full_name), ''), cb.email) AS "createdByName",
    q.created_at AS "createdAt", q.updated_at AS "updatedAt"
  FROM sales_quotes q
  LEFT JOIN users cb ON cb.id = q.created_by
  LEFT JOIN users rv ON rv.id = q.reviewed_by
  LEFT JOIN schools s ON s.id = q.school_id`

type Row = Omit<Quote, 'number' | 'createdAt' | 'updatedAt' | 'reviewedAt' | 'sentAt' | 'closedAt' | 'planSetAt'> & {
  createdAt: Date; updatedAt: Date; reviewedAt: Date | null; sentAt: Date | null; closedAt: Date | null; planSetAt: Date | null
}
const iso = (d: Date | null) => (d ? d.toISOString() : null)
export function toQuote(r: Row): Quote {
  return {
    ...r, number: quoteNumber(r.id, r.createdAt.toISOString()),
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    reviewedAt: iso(r.reviewedAt), sentAt: iso(r.sentAt), closedAt: iso(r.closedAt), planSetAt: iso(r.planSetAt),
  }
}

export async function getQuote(id: number): Promise<Quote | null> {
  await ready()
  const { rows: [row] } = await pool.query<Row>(`${QUOTE_SELECT} WHERE q.id = $1`, [id])
  return row ? toQuote(row) : null
}

/** Salespeople see their own quotes; a sales manager and above see everyone's. */
export const canSeeQuote = (s: JWTPayload, q: Pick<Quote, 'createdBy'>) => q.createdBy === s.userId || can(s.platformRole, 'sales.quotes.all')
export const actorFor = (s: JWTPayload, q: Pick<Quote, 'createdBy'>): Actor => ({
  isOwner: q.createdBy === s.userId && can(s.platformRole, 'sales.quotes'),
  canApprove: can(s.platformRole, 'sales.approve'),
})

export const parseId = (raw: string) => (/^\d{1,9}$/.test(raw) ? Number(raw) : null)

/** Price a quote on the server from today's plan and settings. The builder's own total is never trusted. */
export async function priceOnServer(input: QuoteInput): Promise<{ totals: QuoteTotals; settings: SalesSettings } | { error: string }> {
  const [settings, plans] = await Promise.all([loadSettings(), loadPlans()])
  const plan = plans.find(p => p.tier === input.tier)
  if (!plan) return { error: 'That plan is not on sale right now' }
  const totals = priceQuote(settings, plan, input)
  if (totals.overMax) return { error: `The highest discount is ${settings.maxDiscountPct}%` }
  return { totals, settings }
}
