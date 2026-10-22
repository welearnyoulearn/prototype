import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyWebhookSignature } from '@/lib/cashfree'
import { settleRecharge } from '@/lib/whatsappRecharge'
import { settleRefund } from '@/lib/whatsappClosure'
import { settleBillOrder, settleBillRefund } from '@/lib/billPayments'

// Cashfree payment webhook (notify_url). Public route; auth = HMAC signature over timestamp + raw body.
// The payload is only used to learn WHICH order changed — settleRecharge() asks Cashfree for the real
// state, so a replayed or reordered webhook can never credit anything twice or credit an unpaid order.

const payloadSchema = z.object({
  type: z.string().optional(),
  data: z.object({ order: z.object({ order_id: z.string().min(3).max(45) }) }),
})
// Refund results (REFUND_STATUS_WEBHOOK): only which refund changed; settleRefund asks Cashfree for the result.
const refundSchema = z.object({ data: z.object({ refund: z.object({ refund_id: z.string().min(3).max(60) }) }) })

export async function POST(req: NextRequest) {
  const raw = await req.text()
  if (!verifyWebhookSignature(raw, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  let json: unknown
  try { json = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  const refund = refundSchema.safeParse(json)
  if (refund.success) {
    const refundId = refund.data.data.refund.refund_id
    if (!refundId.startsWith('wrf_') && !refundId.startsWith('brf_')) return NextResponse.json({ ok: true })
    try {
      if (refundId.startsWith('brf_')) await settleBillRefund(refundId)
      else await settleRefund(refundId)
      return NextResponse.json({ ok: true })
    }
    catch (err) { console.error('[cashfree-webhook] refund settle failed', refundId, err); return NextResponse.json({ error: 'Temporary failure' }, { status: 500 }) }
  }
  const parsed = payloadSchema.safeParse(json)
  // Events we don't act on (or other shapes) are acknowledged so Cashfree stops retrying.
  if (!parsed.success) return NextResponse.json({ ok: true })

  const orderId = parsed.data.data.order.order_id
  if (!orderId.startsWith('wa_') && !orderId.startsWith('pl_')) return NextResponse.json({ ok: true })
  try {
    if (orderId.startsWith('pl_')) await settleBillOrder(orderId)
    else await settleRecharge(orderId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    // A 5xx makes Cashfree retry later, which is what we want for a transient failure.
    console.error('[cashfree-webhook] settle failed', orderId, err)
    return NextResponse.json({ error: 'Temporary failure' }, { status: 500 })
  }
}
