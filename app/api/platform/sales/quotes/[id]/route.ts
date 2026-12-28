import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { closeQuotePayLinks, quotePayTablesReady } from '@/lib/quotePayLinks'
import { quoteBodySchema, statusAfterEdit } from '@/lib/sales/quotes'
import { actorFor, canSeeQuote, getQuote, parseId, priceOnServer } from '@/lib/sales/server'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/platform/sales/quotes/[id] — one quote: its owner, or a sales manager and above.
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.quotes.all'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    return NextResponse.json(quote)
  } catch (err) {
    console.error('[platform/sales/quotes/:id GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// PATCH /api/platform/sales/quotes/[id] — change the school, contact or prices. Priced again on the server; a change
// that needs approval sends the quote back to draft.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = quoteBodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid quote' }, { status: 400 })
  const b = parsed.data
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    const who = actorFor(session, quote)
    if (!who.isOwner && !who.canApprove) return NextResponse.json({ error: 'Only the salesperson who made this quote, or their manager, can change it' }, { status: 403 })
    const priced = await priceOnServer(b.input)
    if ('error' in priced) return NextResponse.json({ error: priced.error }, { status: 400 })
    const { totals } = priced
    const status = statusAfterEdit(quote.status, totals.needsApproval)
    if (!status) return NextResponse.json({ error: 'This quote is closed. Reopen it to change it' }, { status: 409 })
    await pool.query(
      `UPDATE sales_quotes SET school_name = $2, contact_name = $3, contact_phone = $4, contact_email = $5, city = $6, state_code = $7, board = $8,
         approx_students = $9, notes = $10, tier = $11, term = $12, input = $13, totals = $14, discount_pct = $15, status = $16,
         review_note = CASE WHEN $16 = status THEN review_note ELSE '' END, updated_at = NOW()
       WHERE id = $1`,
      [id, b.schoolName, b.contactName, b.contactPhone, b.contactEmail, b.city, b.stateCode, b.board, b.approxStudents, b.notes,
        b.input.tier, b.input.term, JSON.stringify(b.input), JSON.stringify(totals), totals.discountPct, status])
    await auditStaff(session, 'update_sales_quote', 'sales_quote', id, b.schoolName,
      { from: { net: quote.totals.net, discountPct: quote.discountPct, status: quote.status }, to: { net: totals.net, discountPct: totals.discountPct, status } })
    // A pay link already sent asks for the old first payment, or the quote now needs approval again: close it (#657).
    if (totals.firstBill !== quote.totals.firstBill || b.contactPhone !== quote.contactPhone || (status === 'draft' && totals.needsApproval)) {
      await closeQuotePayLinks(id).catch(err => console.error('[quotes/:id PATCH] close pay links', id, err))
    }
    return NextResponse.json(await getQuote(id))
  } catch (err) {
    console.error('[platform/sales/quotes/:id PATCH]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// DELETE /api/platform/sales/quotes/[id] — the owner can delete a draft; a sales manager can delete any quote not linked to a school.
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    const who = actorFor(session, quote)
    if (!who.canApprove && !(who.isOwner && quote.status === 'draft')) {
      return NextResponse.json({ error: 'Only a draft can be deleted. Mark it as lost instead' }, { status: 403 })
    }
    if (quote.schoolId) return NextResponse.json({ error: 'This quote is linked to a school and is kept' }, { status: 409 })
    // A quote the school has paid online is a money record and is kept (#657).
    await quotePayTablesReady()
    const { rows: [paid] } = await pool.query(`SELECT 1 FROM sales_quote_pay_orders WHERE quote_id = $1 LIMIT 1`, [id])
    if (paid) return NextResponse.json({ error: 'The school paid online with this quote, so it is kept' }, { status: 409 })
    await closeQuotePayLinks(id).catch(err => console.error('[quotes/:id DELETE] close pay links', id, err))
    await pool.query(`DELETE FROM sales_quotes WHERE id = $1`, [id])
    await auditStaff(session, 'delete_sales_quote', 'sales_quote', id, quote.schoolName, { number: quote.number, status: quote.status, net: quote.totals.net })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[platform/sales/quotes/:id DELETE]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
