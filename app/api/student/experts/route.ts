import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getStudentSession } from '@/lib/auth'
import { studentSchedule } from '@/lib/experts/family'
import { fail, noStore } from '@/lib/experts/http'

// GET /api/student/experts — Experts (#666): the child's booked sessions and paid tuition classes. Join links show only
// while usable (sessions: from 15 minutes before). Who can call: a signed-in student.
export async function GET() {
  const session = await getStudentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await studentSchedule(pool, session), { headers: noStore })
  } catch (err) { return fail('student/experts GET', err) }
}
