import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSession } from '@/lib/auth'
import { ensureMonthlyGrant } from '@/lib/whatsappWallet'
import { getSchoolDashboard } from '@/lib/whatsappDashboard'
import { settlePendingForSchool } from '@/lib/whatsappRecharge'
import { resumePausedCampaigns } from '@/lib/whatsappCampaigns'

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()

// GET /api/whatsapp/wallet?month=YYYY-MM — the signed-in school admin / principal's own WhatsApp credits:
// balance, usage by category and purpose, delivery, daily trend, credit history and recent messages.
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!['school_admin', 'principal'].includes(session.role) || !session.schoolId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const month = monthSchema.safeParse(req.nextUrl.searchParams.get('month') ?? undefined)
  if (!month.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })

  try {
    const schoolId = session.schoolId // from the session only, never the query
    await ensureMonthlyGrant(schoolId)
    // Picks up any online recharge whose webhook hasn't arrived yet.
    await settlePendingForSchool(schoolId).catch(err => console.error('[API] whatsapp/wallet settle', err))
    // Any new credit (monthly plan credit too) restarts messages that paused for lack of it.
    await resumePausedCampaigns(schoolId).catch(err => console.error('[API] whatsapp/wallet resume', err))
    return NextResponse.json(await getSchoolDashboard(schoolId, month.data))
  } catch (err) {
    console.error('[API] whatsapp/wallet', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
