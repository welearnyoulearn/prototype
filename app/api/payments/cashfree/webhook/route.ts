import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyWebhookSignature } from '@/lib/cashfree'
import { settleRecharge } from '@/lib/whatsappRecharge'

// Cashfree payment webhook (notify_url). Public route; auth = HMAC signature over timestamp + raw body.
// The payload is only used to learn WHICH order changed — settleRecharge() asks Cashfree for the real
// state, so a replayed or reordered webhook can never credit anything twice or credit an unpaid order.

const payloadSchema = z.object({
  type: z.string().optional(),
  data: z.object({ order: z.object({ order_id: z.string().min(3).max(45) }) }),
})

export async function POST(req: NextRequest) {
  const raw = await req.text()
  if (!verifyWebhookSignature(raw, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  let json: unknown
  try { json = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  const parsed = payloadSchema.safeParse(json)
  // Events we don't act on (or other shapes) are acknowledged so Cashfree stops retrying.
  if (!parsed.success) return NextResponse.json({ ok: true })

  const orderId = parsed.data.data.order.order_id
  if (!orderId.startsWith('wa_')) return NextResponse.json({ ok: true })
  try {
    await settleRecharge(orderId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    // A 5xx makes Cashfree retry later, which is what we want for a transient failure.
    console.error('[cashfree-webhook] settle failed', orderId, err)
    return NextResponse.json({ error: 'Temporary failure' }, { status: 500 })
  }
}
