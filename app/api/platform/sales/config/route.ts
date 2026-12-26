import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { loadPlans, loadSettings } from '@/lib/sales/server'

// GET /api/platform/sales/config — today's plan prices and the quote settings, for the quote builder and the price sheet.
export async function GET() {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.quotes.all', 'sales.kit', 'sales.settings'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const [settings, plans] = await Promise.all([loadSettings(), loadPlans()])
    return NextResponse.json({ settings, plans })
  } catch (err) {
    console.error('[platform/sales/config GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
