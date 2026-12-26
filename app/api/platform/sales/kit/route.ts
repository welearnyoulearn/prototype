import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { kitItemSchema, type KitItem } from '@/lib/sales/kit'
import { ready } from '@/lib/sales/server'

const KIT_SELECT = `SELECT id, kind, title, description, url, sort_order AS "sortOrder", updated_at AS "updatedAt" FROM sales_kit_items`

// GET /api/platform/sales/kit — every kit item, grouped on the page by kind.
export async function GET() {
  const session = await requirePlatformAdmin(['sales.kit', 'sales.kit.edit'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ready()
    const { rows } = await pool.query<KitItem>(`${KIT_SELECT} ORDER BY kind, sort_order, title`)
    return NextResponse.json(rows)
  } catch (err) {
    console.error('[platform/sales/kit GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/platform/sales/kit — add a link or an uploaded file.
export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin('sales.kit.edit')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = kitItemSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid item' }, { status: 400 })
  const b = parsed.data
  try {
    await ready()
    const { rows: [item] } = await pool.query<KitItem>(
      `INSERT INTO sales_kit_items (kind, title, description, url, sort_order, created_by) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, kind, title, description, url, sort_order AS "sortOrder", updated_at AS "updatedAt"`,
      [b.kind, b.title, b.description, b.url, b.sortOrder, session.userId])
    await auditStaff(session, 'add_sales_kit_item', 'sales_kit_item', item.id, item.title, { kind: b.kind, url: b.url })
    return NextResponse.json(item, { status: 201 })
  } catch (err) {
    console.error('[platform/sales/kit POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
