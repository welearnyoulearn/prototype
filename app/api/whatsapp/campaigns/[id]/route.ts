import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { campaignRecipients, drainCampaigns, listCampaigns } from '@/lib/whatsappCampaigns'

export const maxDuration = 60
const idSchema = z.coerce.number().int().positive()

// GET /api/whatsapp/campaigns/[id] — one message's progress and every recipient's outcome (phones masked).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  const id = idSchema.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const [campaign] = await listCampaigns(auth.schoolId, { id: id.data, limit: 1 })
    if (!campaign) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (campaign.status === 'sending') after(() => drainCampaigns({ campaignId: id.data, maxMs: 40_000 }).catch(err => console.error('[whatsapp] drain', err)))
    return NextResponse.json({ ...campaign, recipients: await campaignRecipients(auth.schoolId, id.data) })
  } catch (err) {
    console.error('[API] whatsapp/campaigns/[id]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
