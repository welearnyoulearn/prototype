import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSchoolPermission } from '@/lib/auth'
import { campaignFailures } from '@/lib/whatsappCredits/campaigns'

const paramsSchema = z.object({ campaignId: z.coerce.number().int().positive() })

// GET /api/school/whatsapp/campaigns/[campaignId]/failures — who a send could not reach and why, to fix their numbers (#696).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ campaignId: string }> }) {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid send' }, { status: 400 })
  try {
    return NextResponse.json({ failures: await campaignFailures(session.schoolId, p.data.campaignId) })
  } catch (err) {
    console.error('[school/whatsapp/failures]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
