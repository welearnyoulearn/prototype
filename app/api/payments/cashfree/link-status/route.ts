import { NextRequest, NextResponse } from 'next/server'
import { payLinkOutcome } from '@/lib/billPayLinks'
import { feeLinkOutcome } from '@/lib/feePayLinks'
import { quoteLinkOutcome } from '@/lib/quotePayLinks'
import { AI_LINK_ID, FEE_LINK_ID, QUOTE_LINK_ID, WA_LINK_ID } from '@/lib/cashfreeWebhook'
import { rechargeLinkOutcome } from '@/lib/whatsappCredits/store'
import { addonLinkOutcome } from '@/lib/aiAddon/store'

// GET /api/payments/cashfree/link-status?link=<link id> — for the page a payer lands on after paying a WLYL bill
// (#650), a school fee (#652), a sales quote's first payment (#657) WhatsApp credits (#696) or a parent's AI tutor add-on (#697). No sign-in: whoever paid may not have a WLYL login on this browser. It checks the
// link with Cashfree (recording a payment that the webhook hasn't brought yet) and answers only whether it is paid,
// the amount, and which kind of link it was.
export async function GET(req: NextRequest) {
  const linkId = req.nextUrl.searchParams.get('link') ?? ''
  try {
    const kind = FEE_LINK_ID.test(linkId) ? 'fee' : QUOTE_LINK_ID.test(linkId) ? 'quote' : WA_LINK_ID.test(linkId) ? 'credits' : AI_LINK_ID.test(linkId) ? 'ai' : 'bill'
    const out = kind === 'fee' ? await feeLinkOutcome(linkId) : kind === 'quote' ? await quoteLinkOutcome(linkId)
      : kind === 'credits' ? await rechargeLinkOutcome(linkId) : kind === 'ai' ? await addonLinkOutcome(linkId) : await payLinkOutcome(linkId)
    if (!out.found) return NextResponse.json({ error: 'Payment link not found' }, { status: 404 })
    return NextResponse.json({ paid: out.paid, amount: out.amount, kind }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[cashfree/link-status]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
