import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { MAX_TICK_SECONDS } from '@/lib/screenTime/rules'
import { getStatus, purgeNowAndThen, recordUse } from '@/lib/screenTime/service'

const body = z.object({ seconds: z.number().int().min(0).max(MAX_TICK_SECONDS * 10) }).strict()

// POST /api/student/screen-time/tick { seconds } — the portal or the app reports active time (about once a minute,
// only while the screen is visible and in use) and gets back the new status. The server decides how much counts.
export async function POST(req: NextRequest) {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const child = { studentId: session.studentId, schoolId: session.schoolId }
    if (!await schoolHasFeature(session.schoolId, 'screen-time')) {
      return NextResponse.json(await getStatus(pool, child, false), { headers: { 'Cache-Control': 'no-store' } })
    }
    const status = await recordUse(pool, child, parsed.data.seconds)
    void purgeNowAndThen(pool)
    return NextResponse.json(status, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[student/screen-time/tick]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
