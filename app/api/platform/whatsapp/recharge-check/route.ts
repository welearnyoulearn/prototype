import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { settleRecharge } from '@/lib/whatsappRecharge'

const schema = z.object({ orderId: z.string().regex(/^wa_\d+_[a-z0-9]+_[a-f0-9]{6}$/) }).strict()

// POST /api/platform/whatsapp/recharge-check { orderId } — support action: ask Cashfree about a pending
// online recharge now (credits the wallet if it was paid). Same idempotent path as the webhook.
export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = schema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Invalid order id' }, { status: 400 })
  try {
    const result = await settleRecharge(body.data.orderId)
    if (!result) return NextResponse.json({ error: 'Recharge not found' }, { status: 404 })
    return NextResponse.json({ status: result.status })
  } catch (err) {
    console.error('[API] platform/whatsapp/recharge-check', err)
    return NextResponse.json({ error: 'Could not reach Cashfree. Try again shortly.' }, { status: 502 })
  }
}
