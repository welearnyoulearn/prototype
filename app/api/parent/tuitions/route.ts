import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { listTuitions } from '@/lib/experts/family'
import { cashfreeConfig } from '@/lib/experts/cashfree'
import { POLICY } from '@/lib/experts/rules'
import { fail, idParam, noStore } from '@/lib/experts/http'

// GET /api/parent/tuitions?student_id= — Experts (#666): online tuition batches for the child's class, seats left, and
// the child's own enrolments. Tutors who teach at the child's school are never shown.
// Who can call: a signed-in parent, for their own child, whose school has tuitions.
export async function GET(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse(req.nextUrl.searchParams.get('student_id'))
  if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
  try {
    const out = await listTuitions(pool, { parentId: session.parentId, studentId: id.data, schoolId: session.schoolId })
    return NextResponse.json({ ...out, paymentsReady: !!cashfreeConfig(), policy: POLICY }, { headers: noStore })
  } catch (err) { return fail('parent/tuitions GET', err) }
}
