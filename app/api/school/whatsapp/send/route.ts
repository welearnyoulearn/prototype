import { NextRequest, NextResponse, after } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { continueSending, createCampaign, processCampaigns } from '@/lib/whatsappCredits/campaigns'
import { firstError, sendSchema } from '@/lib/whatsappCredits/validation'
import pool from '@/lib/db'

export const maxDuration = 300

// POST /api/school/whatsapp/send — sends an approved template to parents or staff, paid in credits (#696).
// The credits for everyone are taken at once; messages WhatsApp can't deliver get theirs back. Sending starts right
// after the answer; a send too big for one run carries itself on, and the daily cron picks up anything left.
export async function POST(req: NextRequest) {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = sendSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    const { rows: [t] } = await pool.query<{ category: string }>(`SELECT category FROM wa_templates WHERE id = $1`, [parsed.data.templateId]).catch(() => ({ rows: [] as { category: string }[] }))
    if (t?.category === 'MARKETING' && !parsed.data.marketingConsent) {
      return NextResponse.json({ error: 'This is a promotional message. Confirm these people agreed to get WhatsApp messages from the school.' }, { status: 400 })
    }
    const out = await createCampaign(session.schoolId, parsed.data, { userId: session.userId, name: session.displayName ?? `user #${session.userId}` })
    after(() => processCampaigns(240_000, out.campaignId)
      .then(async r => { console.log('[school/whatsapp/send] sent', out.campaignId, r); await continueSending(r.left) })
      .catch(err => console.error('[school/whatsapp/send] sender', err)))
    return NextResponse.json(out)
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[school/whatsapp/send]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
