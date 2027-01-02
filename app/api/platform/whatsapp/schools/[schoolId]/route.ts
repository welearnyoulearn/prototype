import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { ledger, schoolRecharges, syncSchoolRechargeLinks, walletBalance } from '@/lib/whatsappCredits/store'
import { schoolCampaigns } from '@/lib/whatsappCredits/campaigns'

const paramsSchema = z.object({ schoolId: z.coerce.number().int().positive() })

// GET /api/platform/whatsapp/schools/[schoolId] — one school's WhatsApp balance, ledger, recharges and sends (#696).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin(['billing', 'pricing'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school' }, { status: 400 })
  try {
    await syncSchoolRechargeLinks(p.data.schoolId)
    const [balance, entries, recharges, campaigns] = await Promise.all([
      walletBalance(p.data.schoolId), ledger(p.data.schoolId, 100), schoolRecharges(p.data.schoolId, 50), schoolCampaigns(p.data.schoolId, 30),
    ])
    return NextResponse.json({ balance, entries, recharges, campaigns }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[platform/whatsapp/school]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
