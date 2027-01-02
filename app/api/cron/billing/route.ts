// GET /api/cron/billing — daily at 06:00 IST (00:30 UTC). On IST days 1–3 it creates last month's
// usage bills (safe to repeat: days 2–3 retry any school that failed); every day it starts plan terms
// saved for later (downgrades at renewal), asks Cashfree about open pay links (a payment whose webhook never came, #650),
// and sends overdue reminders.
// Same auth as cron/usage-digest: Vercel Cron sends Authorization: Bearer <CRON_SECRET>; POST for manual runs.
import { cronAuthResponse } from '@/lib/cronAuth'
import { NextRequest, NextResponse } from 'next/server'
import { applyStartingTerms, runMonthlyBills, sendOverdueReminders, todayIST } from '@/lib/bills'
import { syncOpenPayLinks } from '@/lib/billPayLinks'
import { syncOpenFeePayLinks } from '@/lib/feePayLinks'
import { syncOpenQuotePayLinks } from '@/lib/quotePayLinks'
import { syncOpenRechargeLinks } from '@/lib/whatsappCredits/store'
import { syncOpenAddonLinks } from '@/lib/aiAddon/store'

export async function GET(req: NextRequest) {
  const denied = cronAuthResponse(req, 'cron/billing')
  if (denied) return denied
  try {
    const today = todayIST()
    const [y, m, d] = today.split('-').map(Number)
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
    const bills = d <= 3 ? { month: prev, ...(await runMonthlyBills(prev)) } : null
    const termsStarted = await applyStartingTerms(today)
    // Before reminders, so a bill paid online but not yet recorded isn't chased.
    const payLinks = await syncOpenPayLinks().catch(err => { console.error('[cron/billing] pay links', err); return null })
    // Sales quotes paid online when the school said yes (#657): a missed webhook, or a payment waiting for its plan bill.
    const quoteLinks = await syncOpenQuotePayLinks().catch(err => { console.error('[cron/billing] quote pay links', err); return null })
    const reminders = await sendOverdueReminders()
    // Parents' online fee payments into each school's own Cashfree account (#652): catches a missed webhook.
    const feeLinks = await syncOpenFeePayLinks().catch(err => { console.error('[cron/billing] fee pay links', err); return null })
    // WhatsApp credits bought online (#696): a missed webhook still adds the credits.
    const creditLinks = await syncOpenRechargeLinks().catch(err => { console.error('[cron/billing] whatsapp credit links', err); return null })
    const aiAddonLinks = await syncOpenAddonLinks().catch(err => { console.error('[cron/billing] ai add-on links', err); return null })
    return NextResponse.json({ ok: true, bills, termsStarted, payLinks, quoteLinks, reminders, feeLinks, creditLinks, aiAddonLinks })
  } catch (err) {
    console.error('[cron/billing]', err)
    return NextResponse.json({ error: 'Billing run failed' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  return GET(req)
}
