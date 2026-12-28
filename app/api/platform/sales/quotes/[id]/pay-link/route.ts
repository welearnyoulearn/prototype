import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { BillError } from '@/lib/bills'
import { billPayer, ensurePayLink, payLinkView } from '@/lib/billPayLinks'
import { CashfreeError } from '@/lib/cashfree'
import { auditStaff } from '@/lib/staff/audit'
import { canSeeQuote, getQuote, parseId } from '@/lib/sales/server'

// POST /api/platform/sales/quotes/[id]/pay-link — the Cashfree pay link + QR for the school's unpaid plan bill, so the
// onboarding person can send it by WhatsApp or email, or show the QR (#650). Same permission as setting the plan.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformAdmin('schools.plan')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    if (!quote.schoolId) return NextResponse.json({ error: 'Add the school from this quote first' }, { status: 409 })
    const { rows: [bill] } = await pool.query<{ id: number; notes: string | null; invoice_number: string }>(
      `SELECT id, notes, invoice_number FROM saas_invoices
        WHERE school_id = $1 AND kind = 'plan' AND total_amount > paid_amount
        ORDER BY invoice_date DESC, id DESC LIMIT 1`, [quote.schoolId])
    if (!bill) return NextResponse.json({ error: 'This school has no unpaid plan bill. Monthly plans are billed on the 1st of each month.' }, { status: 404 })
    const actor = session.displayName ?? `user #${session.userId}`
    const link = await ensurePayLink(bill.id, actor)
    if (!link) return NextResponse.json({ error: 'Online payment is off: set CASHFREE_APP_ID and CASHFREE_SECRET_KEY first.' }, { status: 409 })
    const payer = await billPayer(quote.schoolId)
    await auditStaff(session, 'bill_pay_link', 'saas_invoice', bill.id, quote.schoolName, { quoteId: id, amount: link.amount })
      .catch(err => console.error('[audit/bill_pay_link]', err))
    return NextResponse.json({ billId: bill.id, billTitle: bill.notes || bill.invoice_number, ...(await payLinkView(link, { phone: payer?.phone ?? null, email: payer?.email ?? null })) })
  } catch (err) {
    if (err instanceof BillError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof CashfreeError) {
      console.error('[quotes/:id/pay-link] cashfree', err.status, err.code, err.message)
      return NextResponse.json({ error: `Cashfree said: ${err.message}` }, { status: 502 })
    }
    console.error('[platform/sales/quotes/:id/pay-link POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
