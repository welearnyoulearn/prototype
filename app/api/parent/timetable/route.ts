import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getAnySession, getParentSession } from '@/lib/auth'
import { canViewClassTimetable } from '@/lib/timetableAuth'

// GET /api/parent/timetable?school_id=X&class_id=Y
// Returns today's timetable for the student's class (reads class_timetable directly)
export async function GET(req: NextRequest) {
  try {
    // The parent login first: a student login in the same browser must not decide which children a parent sees.
    const parent = await getParentSession()
    const authSession = parent ? { schoolId: parent.schoolId, role: 'parent', actorId: parent.parentId } : await getAnySession()
    if (!authSession) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const p = req.nextUrl.searchParams
    const school_id = p.get('school_id')
    const class_id  = p.get('class_id')
    if (!school_id || !class_id) return NextResponse.json({ error: 'school_id, class_id required' }, { status: 400 })
    if (Number(school_id) !== Number(authSession.schoolId)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (!(await canViewClassTimetable(authSession, class_id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const today = dayNames[new Date().getDay()]

    try {
      const { rows: periods } = await pool.query(
        `SELECT ct.period_number, ct.day_of_week, ct.time_from, ct.time_to,
                ct.subject_name, t.name AS teacher_name, t.department,
                ct.is_break, ct.break_label
         FROM class_timetable ct
         LEFT JOIN teachers t ON t.id = ct.teacher_id
         WHERE ct.school_id = $1 AND ct.class_id = $2
           AND ct.day_of_week = $3 AND ct.template_id IS NULL
         ORDER BY ct.period_number`,
        [school_id, class_id, today]
      )

      const { rows: weekPeriods } = await pool.query(
        `SELECT ct.period_number, ct.day_of_week, ct.time_from, ct.time_to,
                ct.subject_name, t.name AS teacher_name, ct.is_break, ct.break_label
         FROM class_timetable ct
         LEFT JOIN teachers t ON t.id = ct.teacher_id
         WHERE ct.school_id = $1 AND ct.class_id = $2 AND ct.template_id IS NULL
         ORDER BY ct.day_of_week, ct.period_number`,
        [school_id, class_id]
      )

      return NextResponse.json({ periods, week_periods: weekPeriods, day: today })
    } catch (e) { console.error(e); return NextResponse.json({ error: 'Failed' }, { status: 500 }) }
} catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
