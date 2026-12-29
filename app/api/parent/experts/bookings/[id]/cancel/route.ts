import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { cancelBooking } from '@/lib/experts/family'
import { cashfreeGateway } from '@/lib/experts/payments'
import { fail, idParam } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// POST /api/parent/experts/bookings/[id]/cancel — Experts (#666): cancel a session. Unpaid: the hold ends. Paid: a full
// refund 24 hours or more before it starts, none after. Who can call: the parent who booked it, even if the school
// later switched the feature off.
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    return NextResponse.json(await cancelBooking(pool, cashfreeGateway(), { parentId: session.parentId }, id.data))
  } catch (err) { return fail('parent/experts/bookings cancel', err) }
}
