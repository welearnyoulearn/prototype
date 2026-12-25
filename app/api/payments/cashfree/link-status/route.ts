import { NextRequest, NextResponse } from 'next/server'
import { payLinkOutcome } from '@/lib/billPayLinks'

// GET /api/payments/cashfree/link-status?link=<link id> — for the page a payer lands on after paying a bill (#650).
// No sign-in: whoever paid may not have a WLYL login. It checks the link with Cashfree (recording a payment that
// the webhook hasn't brought yet) and answers only whether it is paid and the amount.
export async function GET(req: NextRequest) {
  const linkId = req.nextUrl.searchParams.get('link') ?? ''
  try {
    const out = await payLinkOutcome(linkId)
    if (!out.found) return NextResponse.json({ error: 'Payment link not found' }, { status: 404 })
    return NextResponse.json({ paid: out.paid, amount: out.amount }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[cashfree/link-status]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
