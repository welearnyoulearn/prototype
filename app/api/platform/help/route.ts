import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { helpGuideInputSchema } from '@/lib/help/guides'
import { audited } from '@/lib/staff/auditedRoute'

// GET /api/platform/help — every guide (drafts too) with its feedback counts, plus the last 30 days' search report.
// Who can call: platform admins only.
export async function GET() {
  try {
    if (!await requirePlatformAdmin('help')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const [guides, top, empty] = await Promise.all([
      pool.query(`SELECT id, slug, title, summary, audience, app, category, keywords, steps, video_url, published, views, helpful_yes, helpful_no, updated_at
                    FROM help_guides ORDER BY category, title`),
      pool.query(`SELECT query, COUNT(*)::int AS count FROM help_searches WHERE created_at > NOW() - INTERVAL '30 days'
                   GROUP BY query ORDER BY count DESC, query LIMIT 20`),
      pool.query(`SELECT query, COUNT(*)::int AS count FROM help_searches WHERE results = 0 AND created_at > NOW() - INTERVAL '30 days'
                   GROUP BY query ORDER BY count DESC, query LIMIT 20`),
    ])
    return NextResponse.json({ guides: guides.rows, topSearches: top.rows, noResultSearches: empty.rows })
  } catch (err) {
    console.error('[platform/help GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/platform/help — create a guide. Who can call: platform admins only.
async function handlePOST(req: Request) {
  try {
    if (!await requirePlatformAdmin('help')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = helpGuideInputSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid guide' }, { status: 400 })
    const g = body.data
    const { rows } = await pool.query(
      `INSERT INTO help_guides (slug, title, summary, audience, app, category, keywords, steps, video_url, published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [g.slug, g.title, g.summary, g.audience, g.app, g.category, g.keywords, JSON.stringify(g.steps), g.video_url || null, g.published])
    if (!rows.length) return NextResponse.json({ error: 'A guide with this link name already exists' }, { status: 409 })
    return NextResponse.json({ id: rows[0].id }, { status: 201 })
  } catch (err) {
    console.error('[platform/help POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Each successful change writes one line to Platform Admin → Audit Log (#618).
export const POST = audited(handlePOST)
