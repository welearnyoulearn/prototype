import { NextRequest, NextResponse } from 'next/server'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { BLOCKER_MESSAGE, CampaignError, previewCampaign } from '@/lib/whatsappCampaigns'
import { composeSchema } from '../schema'

// POST /api/whatsapp/campaigns/preview — what the message will look like, who it reaches (and who it
// skips and why), what it costs, and whether the school's credit covers it. Sends nothing.
export async function POST(req: NextRequest) {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  const body = composeSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    const p = await previewCampaign(auth.schoolId, body.data)
    return NextResponse.json({ ...p, blockerMessage: p.blocker ? BLOCKER_MESSAGE[p.blocker] : null })
  } catch (err) {
    if (err instanceof CampaignError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    console.error('[API] whatsapp/campaigns/preview', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
