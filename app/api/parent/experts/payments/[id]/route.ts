import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { parentPayment } from '@/lib/experts/family'
import { cashfreeGateway, confirmPayment } from '@/lib/experts/payments'
import { fail, idParam, noStore, paymentsOff } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/parent/experts/payments/[id] — Experts (#666): the parent's "I've paid" check. Reads the payment back from
// Cashfree and confirms the session or tuition month if it is paid. Who can call: the parent who made the payment.
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const p = await parentPayment(pool, session.parentId, id.data)
    if (!p) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (p.status === 'paid') return NextResponse.json({ state: 'already_paid' }, { headers: noStore })
    const gw = cashfreeGateway()
    if (!gw) return paymentsOff()
    return NextResponse.json(await confirmPayment(pool, gw, p.link_id), { headers: noStore })
  } catch (err) { return fail('parent/experts/payments GET', err) }
}
