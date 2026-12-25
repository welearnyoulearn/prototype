import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { getStatus } from '@/lib/screenTime/service'

// GET /api/student/screen-time — today's limit, use and eye protection for the signed-in student.
// When the school has the feature off this answers { enabled: false } (not 403), so the portal and the app simply don't limit.
export async function GET() {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const child = { studentId: session.studentId, schoolId: session.schoolId }
    const enabled = await schoolHasFeature(session.schoolId, 'screen-time')
    return NextResponse.json(await getStatus(pool, child, enabled), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[student/screen-time]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
