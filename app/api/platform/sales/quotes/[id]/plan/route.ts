import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { canSeeQuote, getQuote, parseId } from '@/lib/sales/server'
import { applyQuotePayments } from '@/lib/quotePayLinks'

// POST /api/platform/sales/quotes/[id]/plan — record that the school's plan was set from this quote. The plan itself is
// set through PUT /api/schools/[id]/subscription (its own checks, term and bill); the page calls this after that succeeds.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformAdmin('schools.plan')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    if (!quote.schoolId) return NextResponse.json({ error: 'Add the school from this quote first' }, { status: 409 })
    const { rows: [sub] } = await pool.query<{ tier: string }>(`SELECT tier FROM school_subscriptions WHERE school_id = $1`, [quote.schoolId])
    if (sub?.tier !== quote.tier) return NextResponse.json({ error: 'The school is not on the plan in this quote yet' }, { status: 409 })
    await pool.query(`UPDATE sales_quotes SET plan_set_at = NOW(), updated_at = NOW() WHERE id = $1`, [id])
    await auditStaff(session, 'sales_quote_plan_set', 'sales_quote', id, quote.schoolName, { schoolId: quote.schoolId, tier: quote.tier, planPrice: quote.totals.planPrice })
    // A first payment the school made online with the quote goes on the plan bill now, or becomes a credit when the
    // plan has no plan bill (monthly) (#657). Usually already done when the plan bill was made.
    await applyQuotePayments(id).catch(err => console.error('[quotes/:id/plan] quote payment not applied', id, err))
    return NextResponse.json(await getQuote(id))
  } catch (err) {
    console.error('[platform/sales/quotes/:id/plan POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
