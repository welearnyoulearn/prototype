import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { audited } from '@/lib/staff/auditedRoute'

// AI answers people reported: the help assistant (help_ai_reports, any portal) and the student app's AI tutor and quiz
// hints (ai_content_reports, #552). Google Play expects these reports to be read and acted on.
const TABLE = { help: 'help_ai_reports', student: 'ai_content_reports' } as const

// GET /api/platform/ai-reports — open reports, newest first. Platform admins only.
export async function GET() {
  try {
    if (!await requirePlatformAdmin(['tickets.all', 'content'])) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    await ensureDB()
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT 'help' AS kind, r.id, 'help' AS source, r.role, r.question, r.answer AS content, r.reason, NULL AS note, r.created_at, s.name AS school_name
           FROM help_ai_reports r LEFT JOIN schools s ON s.id = r.school_id WHERE r.status = 'open'
         UNION ALL
         SELECT 'student', r.id, r.source, 'student', NULL, r.content, r.reason, r.note, r.created_at, s.name
           FROM ai_content_reports r JOIN schools s ON s.id = r.school_id WHERE r.status = 'open') x
       ORDER BY created_at DESC LIMIT 200`)
    return NextResponse.json({ reports: rows })
  } catch (err) {
    console.error('[platform/ai-reports GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

const body = z.object({ kind: z.enum(['help', 'student']), id: z.number().int().positive().max(2147483647) })

// PATCH /api/platform/ai-reports { kind, id } — mark a report as reviewed.
async function handlePATCH(req: NextRequest) {
  try {
    if (!await requirePlatformAdmin(['tickets.all', 'content'])) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const b = body.safeParse(await req.json().catch(() => null))
    if (!b.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const { rowCount } = await pool.query(`UPDATE ${TABLE[b.data.kind]} SET status = 'reviewed' WHERE id = $1`, [b.data.id])
    return rowCount ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (err) {
    console.error('[platform/ai-reports PATCH]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Each successful change writes one line to Platform Admin → Audit Log (#618).
export const PATCH = audited(handlePATCH)
