import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requireSchoolPermission, schoolHasFeature } from '@/lib/auth'
import { FEATURE, schoolSummary } from '@/lib/careers/service'

// Career guidance counts by class for Class 8 to 10 (#661): how many finished the interests activity and how many
// enjoy each area. Counts only, never names. Who can call: school staff with `academics`, for their own school.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

// GET /api/school/careers — { classes: GradeSummary[] }
export async function GET() {
  try {
    const session = await requireSchoolPermission('academics')
    if (!session?.schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const schoolId = Number(session.schoolId)
    if (!await schoolHasFeature(schoolId, FEATURE)) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE }, { status: 403 })
    }
    return NextResponse.json({ classes: await schoolSummary(pool, schoolId) }, NO_STORE)
  } catch (err) {
    console.error('[school/careers GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
