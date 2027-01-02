import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { syncFromMeta } from '@/lib/whatsappCredits/templates'

export const maxDuration = 60

// POST /api/platform/whatsapp/templates/sync — reads Meta's approval answer for every template waiting on it (#696).
export async function POST() {
  const session = await requirePlatformAdmin(['pricing', 'content'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await syncFromMeta())
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[platform/whatsapp/templates/sync]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 200) : 'Something went wrong' }, { status: 502 })
  }
}
