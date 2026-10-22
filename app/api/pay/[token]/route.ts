import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { BILL_ORDER_ID, PayError, publicBill, settleBillOrder, startBillPayment } from '@/lib/billPayments'
import { isPayToken } from '@/lib/payLink'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile } from '@/lib/phone'

// The public pay link of a WLYL bill (/pay/<token>) — no login: the token is the secret, and it only lets
// someone see and pay that one bill. Exempt from the plan lock in proxy.ts, so a locked school can pay.
// DOCS/PAYMENTS-WORKFLOW.md §2.

const startSchema = z.object({
  phone: z.string().max(20).transform(v => normalizeIndianMobile(v)).refine((v): v is string => v !== null, INDIAN_MOBILE_ERROR),
  // Acceptance of the terms (required until the school has accepted the current version) and, for a
  // payment request, the billing details for the tax invoice.
  acceptedBy: z.string().trim().max(120).optional().default(''),
  accept: z.boolean().optional().default(false),
  billing: z.object({
    legalName: z.string().max(255), address: z.string().max(500), city: z.string().max(100),
    stateCode: z.string().max(2), pin: z.string().max(6), gstin: z.string().max(15),
  }).strict().optional(),
}).strict()

const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

// GET /api/pay/<token>[?order=<order id>] — the bill; with ?order= (the Cashfree return), first checks
// that order with Cashfree and records it if paid.
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isPayToken(token)) return NextResponse.json({ error: 'This payment link is not valid.' }, { status: 404, headers: noStore })
  try {
    let result: { status: string; refunded: boolean } | null = null
    let checkFailed = false
    const order = req.nextUrl.searchParams.get('order')
    if (order) {
      if (!BILL_ORDER_ID.test(order)) return NextResponse.json({ error: 'Invalid order' }, { status: 400, headers: noStore })
      // The order must belong to this link's bill.
      const { rows: [own] } = await pool.query(
        `SELECT 1 FROM bill_payment_orders o JOIN saas_invoices i ON i.id = o.invoice_id WHERE o.order_id = $1 AND i.pay_token = $2`, [order, token])
      if (!own) return NextResponse.json({ error: 'Payment not found for this bill.' }, { status: 404, headers: noStore })
      result = await settleBillOrder(order).catch(err => { console.error('[pay] settle failed', order, err); checkFailed = true; return null })
    }
    const bill = await publicBill(token)
    if (!bill) return NextResponse.json({ error: 'This payment link is not valid.' }, { status: 404, headers: noStore })
    return NextResponse.json({ bill, payment: result, checkFailed }, { headers: noStore })
  } catch (err) {
    console.error('[pay GET]', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: noStore })
  }
}

// POST /api/pay/<token> { phone } — starts a Cashfree checkout for the amount left on the bill.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isPayToken(token)) return NextResponse.json({ error: 'This payment link is not valid.' }, { status: 404, headers: noStore })
  const body = startSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) {
    const phoneIssue = body.error.issues.some(i => i.path[0] === 'phone')
    return NextResponse.json({ error: phoneIssue ? INDIAN_MOBILE_ERROR : 'Check the details and try again.' }, { status: 400, headers: noStore })
  }
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || null
    const { phone, acceptedBy, accept, billing } = body.data
    return NextResponse.json(await startBillPayment(token, phone, { acceptedBy, accept, billing, ip }), { headers: noStore })
  } catch (err) {
    if (err instanceof PayError) return NextResponse.json({ error: err.message }, { status: err.status, headers: noStore })
    console.error('[pay POST]', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: noStore })
  }
}
