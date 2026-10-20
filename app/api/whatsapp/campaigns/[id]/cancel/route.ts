import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { cancelCampaign } from '@/lib/whatsappCampaigns'

const idSchema = z.coerce.number().int().positive()

// POST /api/whatsapp/campaigns/[id]/cancel — stop a message that is still sending or paused. Messages
// already sent stay sent (and charged); the rest are never sent and cost nothing.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  const id = idSchema.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    if (!await cancelCampaign(auth.schoolId, id.data)) return NextResponse.json({ error: 'This message has already finished.' }, { status: 409 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[API] whatsapp/campaigns/[id]/cancel', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
