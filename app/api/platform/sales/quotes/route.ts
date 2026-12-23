import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { can } from '@/lib/staff/roles'
import { auditStaff } from '@/lib/staff/audit'
import { addDays } from '@/lib/planExpiry'
import { todayIST } from '@/lib/istDate'
import { OPEN_STATUSES, quoteBodySchema } from '@/lib/sales/quotes'
import { QUOTE_SELECT, getQuote, priceOnServer, ready, toQuote } from '@/lib/sales/server'

const VIEWS = ['open', 'pending', 'won', 'lost', 'all'] as const
type View = (typeof VIEWS)[number]

// GET /api/platform/sales/quotes?view=open|pending|won|lost|all&mine=1 — salespeople get their own quotes;
// a sales manager and above get everyone's (or only their own with mine=1). Also the counts for the page's tabs.
export async function GET(req: NextRequest) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.quotes.all'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const view: View = (VIEWS as readonly string[]).includes(sp.get('view') ?? '') ? sp.get('view') as View : 'open'
  const mine = sp.get('mine') === '1' || !can(session.platformRole, 'sales.quotes.all')
  try {
    await ready()
    const where: string[] = []
    const args: unknown[] = []
    if (mine) { args.push(session.userId); where.push(`q.created_by = $${args.length}`) }
    const scope = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const viewWhere = view === 'open' ? `q.status = ANY($${args.length + 1})` : view === 'all' ? 'TRUE' : `q.status = $${args.length + 1}`
    const viewArgs = view === 'open' ? [[...OPEN_STATUSES]] : view === 'all' ? [] : [view]
    const { rows } = await pool.query(
      `${QUOTE_SELECT} ${scope ? `${scope} AND` : 'WHERE'} ${viewWhere} ORDER BY q.updated_at DESC LIMIT 300`, [...args, ...viewArgs])
    const { rows: [counts] } = await pool.query<Record<'open' | 'pending' | 'won' | 'lost' | 'all' | 'wonMonth' | 'wonMonthValue' | 'toOnboard', number>>(
      `SELECT COUNT(*) FILTER (WHERE q.status = ANY($${args.length + 1}))::int AS open,
              COUNT(*) FILTER (WHERE q.status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE q.status = 'won')::int AS won,
              COUNT(*) FILTER (WHERE q.status = 'lost')::int AS lost,
              COUNT(*)::int AS all,
              COUNT(*) FILTER (WHERE q.status = 'won' AND q.closed_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')::int AS "wonMonth",
              COALESCE(SUM((q.totals->>'net')::numeric) FILTER (WHERE q.status = 'won' AND q.closed_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 0)::float8 AS "wonMonthValue",
              COUNT(*) FILTER (WHERE q.status = 'won' AND q.school_id IS NULL)::int AS "toOnboard"
       FROM sales_quotes q ${scope}`, [...args, [...OPEN_STATUSES]])
    return NextResponse.json({ quotes: rows.map(toQuote), counts, mine })
  } catch (err) {
    console.error('[platform/sales/quotes GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/platform/sales/quotes — a new draft quote, priced on the server.
export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin('sales.quotes')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = quoteBodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid quote' }, { status: 400 })
  const b = parsed.data
  try {
    const priced = await priceOnServer(b.input)
    if ('error' in priced) return NextResponse.json({ error: priced.error }, { status: 400 })
    const { totals, settings } = priced
    await ready()
    const { rows: [{ id }] } = await pool.query<{ id: number }>(
      `INSERT INTO sales_quotes (school_name, contact_name, contact_phone, contact_email, city, state_code, board, approx_students, notes,
         tier, term, input, totals, discount_pct, valid_until, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [b.schoolName, b.contactName, b.contactPhone, b.contactEmail, b.city, b.stateCode, b.board, b.approxStudents, b.notes,
        b.input.tier, b.input.term, JSON.stringify(b.input), JSON.stringify(totals), totals.discountPct, addDays(todayIST(), settings.validDays), session.userId])
    const quote = await getQuote(id)
    await auditStaff(session, 'create_sales_quote', 'sales_quote', id, b.schoolName, { tier: b.input.tier, term: b.input.term, net: totals.net, discountPct: totals.discountPct })
    return NextResponse.json(quote, { status: 201 })
  } catch (err) {
    console.error('[platform/sales/quotes POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
