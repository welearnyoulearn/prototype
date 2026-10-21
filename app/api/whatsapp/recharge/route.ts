import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getSession } from '@/lib/auth'
import { RECHARGE_MAX, RECHARGE_MIN, RechargeError, rechargeInvoiceNumber, settleRecharge, startRecharge } from '@/lib/whatsappRecharge'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile } from '@/lib/phone'

const startSchema = z.object({
  amount: z.number().min(RECHARGE_MIN).max(RECHARGE_MAX).refine(n => Math.round(n * 100) === n * 100, 'At most 2 decimals'),
  // For Cashfree's receipt; "+91 98765-43210" is accepted and stored as 9876543210.
  phone: z.string().max(20).transform(v => normalizeIndianMobile(v)).refine((v): v is string => v !== null, INDIAN_MOBILE_ERROR),
}).strict()
const orderIdSchema = z.string().regex(/^wa_\d+_[a-z0-9]+_[a-f0-9]{6}$/)

async function schoolAdmin() {
  const session = await getSession()
  if (!session) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!['school_admin', 'principal'].includes(session.role) || !session.schoolId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { session, schoolId: session.schoolId }
}

// POST /api/whatsapp/recharge { amount } — start an online recharge of the school's WhatsApp credit.
// Returns the Cashfree payment session the browser opens checkout with. Credit is added only after
// Cashfree confirms the payment (return page / webhook), never on this call.
export async function POST(req: NextRequest) {
  const auth = await schoolAdmin()
  if ('error' in auth) return auth.error
  const body = startSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) {
    const phoneIssue = body.error.issues.some(i => i.path[0] === 'phone')
    return NextResponse.json({ error: phoneIssue ? INDIAN_MOBILE_ERROR : `Recharge between ₹${RECHARGE_MIN} and ₹${RECHARGE_MAX.toLocaleString('en-IN')}.` }, { status: 400 })
  }
  try {
    const out = await startRecharge({
      schoolId: auth.schoolId, amount: body.data.amount, phone: body.data.phone, userId: auth.session.userId, userName: auth.session.displayName ?? null,
    })
    return NextResponse.json(out)
  } catch (err) {
    if (err instanceof RechargeError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[API] whatsapp/recharge POST', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// GET /api/whatsapp/recharge?order_id=… — where a returning payer lands: checks the order with
// Cashfree (credits the wallet if paid) and reports the outcome. Own school's orders only.
export async function GET(req: NextRequest) {
  const auth = await schoolAdmin()
  if ('error' in auth) return auth.error
  const orderId = orderIdSchema.safeParse(req.nextUrl.searchParams.get('order_id'))
  if (!orderId.success) return NextResponse.json({ error: 'Invalid order id' }, { status: 400 })
  try {
    const { rows: [own] } = await pool.query(`SELECT 1 FROM whatsapp_recharges WHERE order_id = $1 AND school_id = $2`, [orderId.data, auth.schoolId])
    if (!own) return NextResponse.json({ error: 'Recharge not found' }, { status: 404 })
    const result = await settleRecharge(orderId.data)
    if (!result) return NextResponse.json({ error: 'Recharge not found' }, { status: 404 })
    const invoiceNumber = result.status === 'paid' ? await rechargeInvoiceNumber(result.orderId) : null
    return NextResponse.json({ orderId: result.orderId, status: result.status, credit: result.credit, total: result.total, invoiceNumber })
  } catch (err) {
    console.error('[API] whatsapp/recharge GET', err)
    return NextResponse.json({ error: 'Could not check the payment yet. It will be credited automatically once confirmed.' }, { status: 502 })
  }
}
