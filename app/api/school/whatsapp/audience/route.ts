import { NextResponse } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import pool from '@/lib/db'

// GET /api/school/whatsapp/audience — the classes and active students to choose from when sending (#696).
// Names only: phone numbers stay on the server.
export async function GET() {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const [classes, students] = await Promise.all([
      pool.query<{ id: number; grade: string; section: string }>(
        `SELECT id, grade, section FROM classes WHERE school_id = $1 ORDER BY grade, section`, [session.schoolId]),
      pool.query<{ id: number; name: string; grade: string | null; section: string | null }>(
        `SELECT id, name, grade, section FROM students WHERE school_id = $1 AND COALESCE(status, 'active') = 'active' ORDER BY grade, section, name LIMIT 20000`, [session.schoolId]),
    ])
    return NextResponse.json({
      classes: classes.rows.map(c => ({ id: c.id, label: `${c.grade} ${c.section}` })),
      students: students.rows.map(s => ({ id: s.id, name: s.name, className: s.grade ? `${s.grade}${s.section ? ` ${s.section}` : ''}` : '' })),
    })
  } catch (err) {
    console.error('[school/whatsapp/audience]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
