import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { actorFor, canSeeQuote, getQuote, parseId } from '@/lib/sales/server'
import { applyQuotePayments } from '@/lib/quotePayLinks'

const bodySchema = z.object({ schoolId: z.number().int().positive() })

// POST /api/platform/sales/quotes/[id]/school — link a won quote to the school added from it (Onboard on the quote page).
// One school per quote; the school must have been added in the last day, so an old customer can't be claimed by a quote.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose the school' }, { status: 400 })
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    const who = actorFor(session, quote)
    if (!who.isOwner && !who.canApprove) return NextResponse.json({ error: 'Only the salesperson who made this quote, or their manager, can link it' }, { status: 403 })
    if (quote.status !== 'won') return NextResponse.json({ error: 'Mark the quote as won first' }, { status: 409 })
    if (quote.schoolId) return NextResponse.json({ error: 'This quote is already linked to a school' }, { status: 409 })
    const { rows: [school] } = await pool.query<{ name: string }>(
      `SELECT name FROM schools WHERE id = $1 AND created_at >= NOW() - INTERVAL '1 day'`, [parsed.data.schoolId])
    if (!school) return NextResponse.json({ error: 'Only a school added in the last day can be linked to a quote' }, { status: 409 })
    const { rowCount } = await pool.query(
      `UPDATE sales_quotes SET school_id = $2, updated_at = NOW() WHERE id = $1 AND school_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM sales_quotes WHERE school_id = $2)`, [id, parsed.data.schoolId])
    if (!rowCount) return NextResponse.json({ error: 'That school is already linked to another quote' }, { status: 409 })
    await auditStaff(session, 'link_sales_quote_school', 'sales_quote', id, quote.schoolName, { schoolId: parsed.data.schoolId, school: school.name })
    // If the school already has its plan bill, a payment made online with the quote goes on it now (#657).
    await applyQuotePayments(id).catch(err => console.error('[quotes/:id/school] quote payment not applied', id, err))
    return NextResponse.json(await getQuote(id))
  } catch (err) {
    console.error('[platform/sales/quotes/:id/school POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
