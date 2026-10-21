// GET/POST /api/cron/whatsapp-campaigns
// Safety net for the WhatsApp composer: sends any campaign messages still pending (normally they go out
// right after the school presses Send, and while the page is open), resumes campaigns paused for credit
// once their school has credit again, settles online recharges whose webhook never arrived, and issues any
// recharge invoice that failed to be created.
// Protected: requires Authorization: Bearer <CRON_SECRET> header.
import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { drainCampaigns, resumePausedCampaigns } from '@/lib/whatsappCampaigns'
import { issueMissingRechargeInvoices, settlePendingForSchool } from '@/lib/whatsappRecharge'
import { settlePendingRefunds } from '@/lib/whatsappClosure'

export const maxDuration = 60

export async function GET(req: NextRequest) { return run(req) }
export async function POST(req: NextRequest) { return run(req) }

async function run(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[cron/whatsapp-campaigns] CRON_SECRET is not configured')
    return NextResponse.json({ error: 'Cron is not configured' }, { status: 503 })
  }
  if ((req.headers.get('authorization') ?? '') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { rows: schools } = await pool.query<{ school_id: number }>(
    `SELECT DISTINCT school_id FROM whatsapp_recharges WHERE status = 'created' AND created_at > NOW() - INTERVAL '2 days'
     UNION SELECT DISTINCT school_id FROM whatsapp_campaigns WHERE status = 'paused'`)
  for (const s of schools) {
    await settlePendingForSchool(s.school_id).catch(err => console.error('[cron/whatsapp-campaigns] settle', s.school_id, err))
    await resumePausedCampaigns(s.school_id).catch(err => console.error('[cron/whatsapp-campaigns] resume', s.school_id, err))
  }
  const invoices = await issueMissingRechargeInvoices()
  const refunds = await settlePendingRefunds()
  const sent = await drainCampaigns({ maxMs: 45_000 })
  return NextResponse.json({ ok: true, schools: schools.length, sent, invoices, refunds })
}
