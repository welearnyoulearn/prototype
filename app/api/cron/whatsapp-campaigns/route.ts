// GET /api/cron/whatsapp-campaigns — every 5 minutes. Sends WhatsApp messages schools queued with credits (#696) that
// the first run, right after Send, didn't reach: a big send, or Meta asking us to slow down. A batch left half-done by
// a run that died is marked failed and its credits returned, never sent twice. Once an hour it also reads Meta's
// approval answers on templates.
// Same auth as the other crons: Vercel Cron sends Authorization: Bearer <CRON_SECRET>; POST for manual runs.
import { NextRequest, NextResponse } from 'next/server'
import { cronAuthResponse } from '@/lib/cronAuth'
import { processCampaigns } from '@/lib/whatsappCredits/campaigns'
import { whatsappTemplatesReady } from '@/lib/whatsappCredits/meta'
import { syncFromMeta } from '@/lib/whatsappCredits/templates'

export const maxDuration = 300

export async function GET(req: NextRequest) {
  const denied = cronAuthResponse(req, 'cron/whatsapp-campaigns')
  if (denied) return denied
  try {
    // Once an hour, read Meta's answer on templates waiting for approval, so approved ones reach schools by themselves.
    const templates = new Date().getUTCMinutes() < 5 && whatsappTemplatesReady()
      ? await syncFromMeta().catch(err => { console.error('[cron/whatsapp-campaigns] template sync', err); return null })
      : null
    return NextResponse.json({ ok: true, templates, ...(await processCampaigns(220_000)) })
  } catch (err) {
    console.error('[cron/whatsapp-campaigns]', err)
    return NextResponse.json({ error: 'Sending failed' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  return GET(req)
}
