import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { helpGuideInputSchema } from '@/lib/help/guides'
import { audited } from '@/lib/staff/auditedRoute'

type Ctx = { params: Promise<{ id: string }> }

async function guideId(ctx: Ctx): Promise<number | null> {
  const id = Number((await ctx.params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

// PUT /api/platform/help/:id — replace a guide's content. Who can call: platform admins only.
async function handlePUT(req: Request, ctx: Ctx) {
  try {
    if (!await requirePlatformAdmin('help')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = await guideId(ctx)
    if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    const body = helpGuideInputSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid guide' }, { status: 400 })
    const g = body.data
    const { rowCount } = await pool.query(
      `UPDATE help_guides SET slug = $1, title = $2, summary = $3, audience = $4, app = $5, category = $6, keywords = $7, steps = $8,
              video_url = $9, published = $10, updated_at = NOW() WHERE id = $11`,
      [g.slug, g.title, g.summary, g.audience, g.app, g.category, g.keywords, JSON.stringify(g.steps), g.video_url || null, g.published, id])
    if (!rowCount) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return NextResponse.json({ error: 'A guide with this link name already exists' }, { status: 409 })
    console.error('[platform/help PUT]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// DELETE /api/platform/help/:id. Who can call: platform admins only.
async function handleDELETE(_req: Request, ctx: Ctx) {
  try {
    if (!await requirePlatformAdmin('help')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = await guideId(ctx)
    if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    const { rowCount } = await pool.query(`DELETE FROM help_guides WHERE id = $1`, [id])
    if (!rowCount) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[platform/help DELETE]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Each successful change writes one line to Platform Admin → Audit Log (#618).
export const PUT = audited(handlePUT)
export const DELETE = audited(handleDELETE)
