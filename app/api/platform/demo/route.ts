import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { demoSchema } from '@/lib/staff/demo'

// GET /api/platform/demo — the demo school's address and sign-ins on the test website. Null until a manager adds it.
export async function GET() {
  try {
    if (!await requirePlatformAdmin('demo')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { rows: [demo] } = await pool.query(`SELECT site_url, school_name, note, logins FROM support_demo_school WHERE id = 1`)
    return NextResponse.json({ demo: demo ?? null }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[platform/demo GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// PUT /api/platform/demo { site_url, school_name, note, logins } — managers only. The live website is refused.
export async function PUT(req: NextRequest) {
  try {
    const session = await requirePlatformAdmin('demo.edit')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = demoSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    const d = body.data
    await pool.query(
      `INSERT INTO support_demo_school (id, site_url, school_name, note, logins) VALUES (1, $1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET site_url = $1, school_name = $2, note = $3, logins = $4, updated_at = NOW()`,
      [d.site_url, d.school_name, d.note, JSON.stringify(d.logins)])
    await auditStaff(session, 'change_demo_school', 'demo', 1, d.school_name, { site: d.site_url, roles: d.logins.map(l => l.role) })
    return NextResponse.json({ demo: d })
  } catch (err) {
    console.error('[platform/demo PUT]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
