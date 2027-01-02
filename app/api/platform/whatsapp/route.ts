import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { allRecharges, getCreditSettings } from '@/lib/whatsappCredits/store'
import { schoolWallets, takings } from '@/lib/whatsappCredits/overview'
import { whatsappSendingReady, whatsappTemplatesReady } from '@/lib/whatsappCredits/meta'
import { payOnlineEnabled } from '@/lib/billPayLinks'

// GET /api/platform/whatsapp — Platform Admin → WhatsApp (#696): prices, every school's balance, recent recharges and
// WLYL's takings against the estimated Meta cost.
export async function GET() {
  const session = await requirePlatformAdmin(['billing', 'pricing', 'content'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const [settings, wallets, recharges, money] = await Promise.all([getCreditSettings(), schoolWallets(), allRecharges(), takings()])
    return NextResponse.json({
      settings, wallets, recharges, takings: money,
      ready: { sending: whatsappSendingReady(), templates: whatsappTemplatesReady(), payOnline: payOnlineEnabled() },
    }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[platform/whatsapp GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
