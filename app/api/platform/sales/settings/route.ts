import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { salesSettingsSchema } from '@/lib/sales/settings'
import { loadSettings, ready } from '@/lib/sales/server'

// GET /api/platform/sales/settings — GST, term discounts, discount limits, add-ons and one-time charges.
export async function GET() {
  const session = await requirePlatformAdmin('sales.settings')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await loadSettings())
  } catch (err) {
    console.error('[platform/sales/settings GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// PUT /api/platform/sales/settings — replaces the settings. Quotes already made keep the prices they were made with.
export async function PUT(req: NextRequest) {
  const session = await requirePlatformAdmin('sales.settings')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = salesSettingsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' }, { status: 400 })
  try {
    const old = await loadSettings()
    await ready()
    await pool.query(
      `INSERT INTO sales_settings (id, settings, updated_by, updated_at) VALUES (1, $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET settings = $1, updated_by = $2, updated_at = NOW()`,
      [JSON.stringify(parsed.data), session.userId])
    await auditStaff(session, 'update_sales_settings', 'sales_settings', 1, 'Quote settings', { old, new: parsed.data })
    return NextResponse.json(parsed.data)
  } catch (err) {
    console.error('[platform/sales/settings PUT]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
