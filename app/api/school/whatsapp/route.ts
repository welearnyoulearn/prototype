import { NextResponse, after } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { getCreditSettings, walletBalance, CreditError } from '@/lib/whatsappCredits/store'
import { continueSending, hasWaitingMessages, processCampaigns, schoolCampaigns, schoolTemplates } from '@/lib/whatsappCredits/campaigns'
import { schoolRequests } from '@/lib/whatsappCredits/templates'
import { whatsappSendingReady } from '@/lib/whatsappCredits/meta'
import { payOnlineEnabled } from '@/lib/billPayLinks'

export const maxDuration = 300

// GET /api/school/whatsapp — the school's WhatsApp section (#696): credit balance, prices, the approved templates it can
// send, its recent sends and its own template requests.
export async function GET() {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    // Messages still waiting after a run stopped short get sent now, rather than at the next daily cron.
    if (whatsappSendingReady() && await hasWaitingMessages(session.schoolId)) {
      after(() => processCampaigns(120_000).then(r => continueSending(r.left)).catch(err => console.error('[school/whatsapp GET] sender', err)))
    }
    const [settings, balance, templates, campaigns, requests] = await Promise.all([
      getCreditSettings(), walletBalance(session.schoolId), schoolTemplates(session.schoolId),
      schoolCampaigns(session.schoolId), schoolRequests(session.schoolId),
    ])
    return NextResponse.json({
      balance, low: balance < settings.lowBalanceCredits, sendingReady: whatsappSendingReady(), payOnline: payOnlineEnabled(),
      prices: {
        pricePerCredit: settings.pricePerCredit, gstPercent: settings.gstPercent, creditsUtility: settings.creditsUtility,
        creditsMarketing: settings.creditsMarketing, minRechargeCredits: settings.minRechargeCredits, maxRechargeCredits: settings.maxRechargeCredits,
        packs: settings.packs, salesOpen: settings.salesOpen,
      },
      templates, campaigns, requests,
    }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[school/whatsapp GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
