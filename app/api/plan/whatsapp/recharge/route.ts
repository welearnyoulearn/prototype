import { NextRequest, NextResponse } from 'next/server'
import { requireSchoolPermission, schoolHasFeature } from '@/lib/auth'
import { payLinkView } from '@/lib/billPayLinks'
import { CashfreeError } from '@/lib/cashfree'
import { CreditError, startRecharge } from '@/lib/whatsappCredits/store'
import { firstError, rechargeSchema } from '@/lib/whatsappCredits/validation'

// POST /api/plan/whatsapp/recharge — a Cashfree link (and QR) to buy WhatsApp credits (#696). The credits are added
// as soon as Cashfree confirms the payment. Under /api/plan/ so a school whose plan has run out can still pay.
export async function POST(req: NextRequest) {
  const session = await requireSchoolPermission('plan')
  if (!session?.schoolId) return NextResponse.json({ error: 'Only the school admin can buy credits.' }, { status: 401 })
  const parsed = rechargeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    if (!await schoolHasFeature(session.schoolId, 'whatsapp-messaging')) {
      return NextResponse.json({ error: 'WhatsApp messaging is not part of your plan. Ask your WLYL contact.' }, { status: 403 })
    }
    const out = await startRecharge(session.schoolId, parsed.data.credits, session.displayName ?? `user #${session.userId}`)
    if (!out) return NextResponse.json({ error: 'Online payment isn’t available yet. Pay by bank transfer or UPI and tell WLYL: they will add the credits.' }, { status: 409 })
    return NextResponse.json({ link: await payLinkView(out.link), recharge: out.recharge })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof CashfreeError) {
      console.error('[plan/whatsapp/recharge] cashfree', err.status, err.code, err.message)
      return NextResponse.json({ error: 'The payment page couldn’t be opened just now. Try again in a minute.' }, { status: 502 })
    }
    console.error('[plan/whatsapp/recharge]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
