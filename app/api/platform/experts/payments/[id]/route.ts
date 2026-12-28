import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { markRefunded, retrySplit } from '@/lib/experts/admin'
import { cashfreeGateway } from '@/lib/experts/payments'
import { fail, idParam, paymentsOff, zodError } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/platform/experts/payments/[id] — Experts (#666): record that WLYL refunded the family in Cashfree, or try
// the expert's payout again. Who can call: WLYL staff with the experts permission.
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('refunded'), note: z.string().max(300).nullable().optional() }),
  z.object({ action: z.literal('retry_split') }),
])

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    if (parsed.data.action === 'refunded') {
      await markRefunded(pool, id.data, parsed.data.note ?? null)
      await auditStaff(session, 'expert_payment_refunded', 'expert_payment', id.data, `Payment ${id.data}`)
      return NextResponse.json({ ok: true })
    }
    const gw = cashfreeGateway()
    if (!gw) return paymentsOff()
    const result = await retrySplit(pool, gw, id.data)
    await auditStaff(session, 'expert_payout_retry', 'expert_payment', id.data, `Payment ${id.data}`, { result })
    return NextResponse.json({ result })
  } catch (err) { return fail('platform/experts/payments PATCH', err) }
}
