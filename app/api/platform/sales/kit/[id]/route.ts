import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { kitItemSchema, type KitItem } from '@/lib/sales/kit'
import { parseId, ready } from '@/lib/sales/server'

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/platform/sales/kit/[id] — change a kit item.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin('sales.kit.edit')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = kitItemSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid item' }, { status: 400 })
  const b = parsed.data
  try {
    await ready()
    const { rows: [item] } = await pool.query<KitItem>(
      `UPDATE sales_kit_items SET kind = $2, title = $3, description = $4, url = $5, sort_order = $6, updated_at = NOW() WHERE id = $1
       RETURNING id, kind, title, description, url, sort_order AS "sortOrder", updated_at AS "updatedAt"`,
      [id, b.kind, b.title, b.description, b.url, b.sortOrder])
    if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    await auditStaff(session, 'update_sales_kit_item', 'sales_kit_item', id, item.title, { kind: b.kind, url: b.url })
    return NextResponse.json(item)
  } catch (err) {
    console.error('[platform/sales/kit PATCH]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// DELETE /api/platform/sales/kit/[id] — remove a kit item (an uploaded file stays in storage).
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin('sales.kit.edit')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    await ready()
    const { rows: [gone] } = await pool.query<{ title: string; url: string }>(`DELETE FROM sales_kit_items WHERE id = $1 RETURNING title, url`, [id])
    if (!gone) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    await auditStaff(session, 'delete_sales_kit_item', 'sales_kit_item', id, gone.title, { url: gone.url })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[platform/sales/kit DELETE]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
