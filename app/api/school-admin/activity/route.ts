import { NextRequest, NextResponse } from 'next/server'
import pool, { ensureDB } from '@/lib/db'
import { requireSchoolPermission } from '@/lib/auth'
import { SCHOOL_AUDIT_ACTIONS } from '@/lib/school/auditPath'

// GET /api/school-admin/activity?limit=50&before=<id>&type=student|teacher|marks|attendance|staff
// The school's Activity log (#624): newest first, for the school admin and the principal.
const TYPES = ['student', 'teacher', 'marks', 'attendance', 'staff']

export async function GET(req: NextRequest) {
  try {
    await ensureDB()
    const session = await requireSchoolPermission('audit')
    if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const q = req.nextUrl.searchParams
    const limit = Math.min(100, Math.max(1, Number(q.get('limit')) || 50))
    const before = Number(q.get('before')) > 0 ? Number(q.get('before')) : null
    const type = TYPES.includes(q.get('type') ?? '') ? q.get('type') : null
    const { rows } = await pool.query(
      `SELECT id, actor_type, actor_name, action, entity_type, entity_id, details, created_at
       FROM school_audit_log
       WHERE school_id = $1 AND ($2::bigint IS NULL OR id < $2) AND ($3::text IS NULL OR entity_type = $3)
       ORDER BY id DESC LIMIT $4`,
      [session.schoolId, before, type, limit + 1],
    )
    const more = rows.length > limit
    const items = rows.slice(0, limit).map(r => ({
      ...r, label: SCHOOL_AUDIT_ACTIONS[r.action as keyof typeof SCHOOL_AUDIT_ACTIONS] ?? r.action,
    }))
    return NextResponse.json({ items, next: more ? items[items.length - 1].id : null })
  } catch (err: unknown) {
    console.error('[API] school activity', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
