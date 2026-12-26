import { NextResponse } from 'next/server'
import { getStudentSession } from '@/lib/auth'
import { classLeaderboard } from '@/lib/classLeaderboard'

// GET /api/student/class-circle/leaderboard — reward points earned by everyone in the student's own grade and section.
// Who can call: the student themself. The class comes from the session's student, never from the request.
export async function GET() {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const board = await classLeaderboard(session.studentId, session.schoolId)
    if (!board) return NextResponse.json({ error: 'Student not found' }, { status: 404 })
    return NextResponse.json(board, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err: unknown) {
    console.error('[class-circle/leaderboard]', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
