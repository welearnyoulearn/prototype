import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSchoolPermission } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { cancelCampaign } from '@/lib/whatsappCredits/campaigns'

const paramsSchema = z.object({ campaignId: z.coerce.number().int().positive() })

// POST /api/school/whatsapp/campaigns/[campaignId]/cancel — stops a send part-way; unsent messages' credits come back (#696).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ campaignId: string }> }) {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid send' }, { status: 400 })
  try {
    return NextResponse.json(await cancelCampaign(session.schoolId, p.data.campaignId, session.displayName ?? `user #${session.userId}`))
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[school/whatsapp/cancel]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
