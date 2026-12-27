import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { payTuition } from '@/lib/experts/family'
import { cashfreeGateway } from '@/lib/experts/payments'
import { appUrl, fail, noStore, paymentsOff, zodError } from '@/lib/experts/http'

// POST /api/parent/tuitions/pay — Experts (#666): join a batch (this month) or pay for next month (from the 25th), and
// get the Cashfree payment page. Who can call: a signed-in parent, for their own child, whose school has tuitions.
const body = z.object({
  studentId: z.number().int().positive(),
  batchId: z.number().int().positive(),
  consent: z.literal(true, { message: 'Please confirm you agree to the tuition for your child.' }),
})

export async function POST(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    const gw = cashfreeGateway()
    if (!gw) return paymentsOff()
    const f = { parentId: session.parentId, studentId: parsed.data.studentId, schoolId: session.schoolId }
    return NextResponse.json(await payTuition(pool, gw, f, parsed.data.batchId, { appUrl: appUrl() }), { status: 201, headers: noStore })
  } catch (err) { return fail('parent/tuitions/pay', err) }
}
