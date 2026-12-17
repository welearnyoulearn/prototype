import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { listGamesForStudent } from '@/lib/games/service'

// GET /api/student/games — the live games with this student's best, last played day and today's daily state.
export async function GET() {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await schoolHasFeature(session.schoolId, 'student-games')) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: 'student-games' }, { status: 403 })
    }
    const view = await listGamesForStudent(pool, { studentId: session.studentId, schoolId: session.schoolId })
    return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[student/games]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
