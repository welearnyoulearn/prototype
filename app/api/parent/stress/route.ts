import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { parentView } from '@/lib/stress/service'
import { parentOwnsChild } from '@/lib/studentSearch/service'

// GET /api/parent/stress?student_id= — Stress helper (#665), parent side: how stressed the child felt each day this
// week and the last alert. Never the child's answers or causes. Who can call: a signed-in parent, for their own child.
const studentId = z.coerce.number().int().positive()

export async function GET(req: NextRequest) {
  try {
    const session = await getParentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = studentId.safeParse(req.nextUrl.searchParams.get('student_id'))
    if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
    const child = { studentId: id.data, schoolId: session.schoolId }
    if (!await parentOwnsChild(pool, session.parentId, child)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!await schoolHasFeature(session.schoolId, 'stress-helper')) return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
    const [view, booking] = await Promise.all([parentView(pool, child), schoolHasFeature(session.schoolId, 'expert-sessions')])
    return NextResponse.json({ enabled: true, bookingEnabled: booking, ...view }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[parent/stress]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
