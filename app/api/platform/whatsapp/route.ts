import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { getPlatformOverview } from '@/lib/whatsappDashboard'

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()

// GET /api/platform/whatsapp?month=YYYY-MM — every school's balance and WhatsApp use for one IST month,
// totals, our Meta cost against what schools were billed, and the current rates.
export async function GET(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const month = monthSchema.safeParse(req.nextUrl.searchParams.get('month') ?? undefined)
  if (!month.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })
  try {
    return NextResponse.json(await getPlatformOverview(month.data))
  } catch (err) {
    console.error('[API] platform/whatsapp', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
