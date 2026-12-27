import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { HELPLINE } from '@/lib/mood/rules'
import { FEATURE, parentView } from '@/lib/mood/service'
import { parentOwnsChild } from '@/lib/studentSearch/service'

// GET /api/parent/mood?student_id= — a child's last 7 days as counts, and the alerts of the last 30 days (#656).
// Who can call: a signed-in parent, only for a child linked to them. Never the daily answers.
const studentId = z.coerce.number().int().positive()

export async function GET(req: NextRequest) {
  try {
    const session = await getParentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = studentId.safeParse(req.nextUrl.searchParams.get('student_id'))
    if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
    const child = { studentId: id.data, schoolId: session.schoolId }
    if (!await parentOwnsChild(pool, session.parentId, child)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!await schoolHasFeature(child.schoolId, FEATURE)) return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
    return NextResponse.json({ enabled: true, helpline: HELPLINE, ...await parentView(pool, child) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[parent/mood GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
