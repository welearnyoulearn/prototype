import { NextResponse } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { schoolRecharges, syncSchoolRechargeLinks, walletBalance } from '@/lib/whatsappCredits/store'

// GET /api/plan/whatsapp — the school's WhatsApp credit balance and its recharges (#696). Checks open payment links
// with Cashfree first, so a payment whose webhook hasn't arrived yet still shows.
export async function GET() {
  const session = await requireSchoolPermission(['plan', 'notices'])
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await syncSchoolRechargeLinks(session.schoolId)
    const [balance, recharges] = await Promise.all([walletBalance(session.schoolId), schoolRecharges(session.schoolId)])
    return NextResponse.json({ balance, recharges }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[plan/whatsapp GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
