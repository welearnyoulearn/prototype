import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requireSchoolPermission, schoolHasFeature } from '@/lib/auth'
import { FEATURE_SESSIONS } from '@/lib/experts/rules'
import { schoolSessionCounts } from '@/lib/experts/school'

// GET /api/school/expert-sessions — Student sessions (#671): how many psychologist sessions the school's students had
// each month for the last six months, and how many are booked ahead. Counts only, never names.
// Who can call: school staff with the portal permission, for their own school, when expert-sessions is on.
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

export async function GET() {
  try {
    const session = await requireSchoolPermission('portal')
    if (!session?.schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const schoolId = Number(session.schoolId)
    if (!await schoolHasFeature(schoolId, FEATURE_SESSIONS)) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE_SESSIONS }, { status: 403 })
    }
    return NextResponse.json(await schoolSessionCounts(pool, schoolId), NO_STORE)
  } catch (err) {
    console.error('[school/expert-sessions GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
