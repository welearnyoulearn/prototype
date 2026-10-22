import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getBill } from '@/lib/bills'
import { invoicePdf } from '@/lib/invoicePdf'
import { isPayToken } from '@/lib/payLink'

// GET /api/pay/<token>/invoice — the bill as a PDF: the tax invoice once issued, else the payment request.
// Public with the bill's secret token so WhatsApp can fetch it as the message's document (and the school can
// download it from the email). Shows nothing beyond the bill. DOCS/PAYMENTS-WORKFLOW.md §2.5.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isPayToken(token)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const { rows: [r] } = await pool.query<{ id: number; name: string; address: string | null; city: string | null }>(
      `SELECT i.id, s.name, s.address, s.city FROM saas_invoices i JOIN schools s ON s.id = i.school_id
        WHERE i.pay_token = $1 AND i.kind = 'plan' AND i.cancelled_at IS NULL AND i.total_amount > 0`, [token])
    if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const bill = await getBill(r.id)
    const pdf = invoicePdf(bill, { name: r.name, address: r.address, city: r.city })
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${(bill.number ?? 'bill').replace(/[^A-Za-z0-9-]/g, '')}.pdf"`,
        'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex',
      },
    })
  } catch (err) {
    console.error('[pay invoice]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
