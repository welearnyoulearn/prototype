import { NextRequest, NextResponse } from 'next/server'
import { requirePlatformAdmin, type JWTPayload } from '@/lib/auth'
import { BillError } from '@/lib/bills'
import { payLinkView } from '@/lib/billPayLinks'
import { CashfreeError } from '@/lib/cashfree'
import { ensureQuotePayLink, quotePayState, syncQuotePayLinks } from '@/lib/quotePayLinks'
import { auditStaff } from '@/lib/staff/audit'
import { actorFor, canSeeQuote, getQuote, parseId } from '@/lib/sales/server'

// The school pays the quote's first payment online when it says yes (#657).
//
// GET  /api/platform/sales/quotes/[id]/online-pay — what was paid on this quote, what is left, and its live pay link
//      and QR, if one was made. Asks Cashfree first, so a payment the webhook hasn't brought yet shows.
// POST /api/platform/sales/quotes/[id]/online-pay — makes (or reuses) the Cashfree pay link and QR for what is left,
//      for the salesperson to send with the quote. Only the salesperson who made the quote, or their manager.
// Test mode unless CASHFREE_ENV=production.

type Ctx = { params: Promise<{ id: string }> }

async function load(id: number, session: JWTPayload) {
  const quote = await getQuote(id)
  return quote && canSeeQuote(session, quote) ? quote : null
}

async function view(quoteId: number, firstBill: number, phone: string, email: string) {
  const state = await quotePayState(quoteId, firstBill)
  return { ...state, link: state.link ? await payLinkView(state.link, { phone: phone || null, email: email || null }) : null }
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await load(id, session)
    if (!quote) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    await syncQuotePayLinks(id).catch(err => console.error('[quotes/:id/online-pay] sync', id, err))
    return NextResponse.json(await view(id, quote.totals.firstBill, quote.contactPhone, quote.contactEmail), { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[platform/sales/quotes/:id/online-pay GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await load(id, session)
    if (!quote) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    const who = actorFor(session, quote)
    if (!who.isOwner && !who.canApprove) return NextResponse.json({ error: 'Only the salesperson who made this quote, or their manager, can get its pay link' }, { status: 403 })
    const actor = session.displayName ?? `user #${session.userId}`
    const link = await ensureQuotePayLink(id, actor)
    if (!link) return NextResponse.json({ error: 'Online payment is off: set CASHFREE_APP_ID and CASHFREE_SECRET_KEY first.' }, { status: 409 })
    await auditStaff(session, 'sales_quote_pay_link', 'sales_quote', id, quote.schoolName, { number: quote.number, amount: link.amount, expiresAt: link.expiresAt })
      .catch(err => console.error('[audit/sales_quote_pay_link]', err))
    return NextResponse.json(await view(id, quote.totals.firstBill, quote.contactPhone, quote.contactEmail))
  } catch (err) {
    if (err instanceof BillError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof CashfreeError) {
      console.error('[quotes/:id/online-pay] cashfree', err.status, err.code, err.message)
      return NextResponse.json({ error: `Cashfree said: ${err.message}` }, { status: 502 })
    }
    console.error('[platform/sales/quotes/:id/online-pay POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
