import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { cashfreeConfig, linkIdFromWebhook, verifyWebhook } from '@/lib/experts/cashfree'
import { cashfreeGateway, confirmPayment } from '@/lib/experts/payments'

// POST /api/experts/cashfree/webhook — Experts (#666): Cashfree tells us a payment link changed. The body is only a
// hint: after checking the signature we read the link back from Cashfree before confirming anything.
// Who can call: Cashfree (signed with the WLYL secret key).
export async function POST(req: NextRequest) {
  const cfg = cashfreeConfig()
  const gw = cashfreeGateway()
  if (!cfg || !gw) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  const raw = await req.text()
  if (!verifyWebhook(raw, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'), cfg.secret)) {
    return NextResponse.json({ error: 'Bad signature' }, { status: 401 })
  }
  const linkId = linkIdFromWebhook(raw)
  if (!linkId) return NextResponse.json({ ok: true, ignored: true })
  try {
    const result = await confirmPayment(pool, gw, linkId)
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error('[experts/cashfree/webhook]', err)
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
}
