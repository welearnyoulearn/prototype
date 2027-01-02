import { NextRequest, NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { saveCreditSettings } from '@/lib/whatsappCredits/store'
import { firstError, settingsSchema } from '@/lib/whatsappCredits/validation'

// PUT /api/platform/whatsapp/settings — WhatsApp credit prices, packs and limits (#696). Only people who can change
// prices. A recharge already started keeps the price it was started at.
export async function PUT(req: NextRequest) {
  const session = await requirePlatformAdmin('pricing')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = settingsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    const packs = [...parsed.data.packs].sort((a, b) => a.credits - b.credits)
    const settings = await saveCreditSettings({ ...parsed.data, packs }, { id: session.userId, email: null, name: session.displayName ?? `staff #${session.userId}` })
    return NextResponse.json({ settings })
  } catch (err) {
    console.error('[platform/whatsapp/settings]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
