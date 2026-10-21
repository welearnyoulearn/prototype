import { NextRequest, NextResponse, after } from 'next/server'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { CampaignError, createCampaign, drainCampaigns, listCampaigns, resumePausedCampaigns } from '@/lib/whatsappCampaigns'
import { ensureMonthlyGrant } from '@/lib/whatsappWallet'
import { composeSchema } from './schema'

export const maxDuration = 60

// GET /api/whatsapp/campaigns — the school's recent messages and their progress. While one is still
// sending, this also sends its next batch after responding (the page polls every few seconds).
export async function GET() {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  try {
    // Credit may have arrived another way (monthly plan credit, manual credit): restart anything that
    // paused for lack of credit before listing.
    await ensureMonthlyGrant(auth.schoolId)
    await resumePausedCampaigns(auth.schoolId)
    const list = await listCampaigns(auth.schoolId)
    if (list.some(c => c.status === 'sending')) after(() => drainCampaigns({ schoolId: auth.schoolId, maxMs: 40_000 }).catch(err => console.error('[whatsapp] drain', err)))
    return NextResponse.json(list)
  } catch (err) {
    console.error('[API] whatsapp/campaigns GET', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/whatsapp/campaigns — send a library template to an audience. Accepted only if the school's
// available credit covers every message; sending starts right after the response.
export async function POST(req: NextRequest) {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  const body = composeSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    const out = await createCampaign(auth.schoolId, body.data, { userId: auth.session.userId, name: auth.session.displayName ?? null })
    after(() => drainCampaigns({ campaignId: out.id, maxMs: 50_000 }).catch(err => console.error('[whatsapp] drain', err)))
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    if (err instanceof CampaignError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    console.error('[API] whatsapp/campaigns POST', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
