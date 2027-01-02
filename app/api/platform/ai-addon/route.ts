import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { addonOverview, saveAddonSettings } from '@/lib/aiAddon/store'
import { CAP_PERIODS, settingsProblem } from '@/lib/aiAddon/rules'

// AI tutor add-on (#697): the price, length and question cap parents buy, what it has taken, and which schools offer it.
const settingsSchema = z.object({
  priceRupees: z.number().min(0).max(100_000),
  gstPercent: z.number().min(0).max(50),
  days: z.number().int().min(1).max(3660),
  questionCap: z.number().int().min(1).max(100_000),
  capPeriod: z.enum(CAP_PERIODS),
  salesOpen: z.boolean(),
})

// GET /api/platform/ai-addon — settings, takings, recent purchases and each school's add-on switch.
export async function GET() {
  const session = await requirePlatformAdmin(['billing', 'pricing'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await addonOverview(), { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[platform/ai-addon GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// PUT /api/platform/ai-addon — saves the settings. Only people who can change prices. A link already made keeps its price.
export async function PUT(req: NextRequest) {
  const session = await requirePlatformAdmin('pricing')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = settingsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' }, { status: 400 })
  const problem = settingsProblem(parsed.data)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })
  try {
    const settings = await saveAddonSettings(parsed.data, { id: session.userId, email: null, name: session.displayName ?? `staff #${session.userId}` })
    return NextResponse.json({ settings })
  } catch (err) {
    console.error('[platform/ai-addon PUT]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
