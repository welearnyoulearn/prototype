import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { FEATURE, parentView } from '@/lib/bus/service'
import { parentOwnsChild } from '@/lib/studentSearch/service'

// One child's school bus for their parent (#663): the route and stop, and while a trip runs, where the bus was last
// seen and roughly how long until it reaches the stop. Who can call: a signed-in parent, only for a linked child.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const studentId = z.coerce.number().int().positive()

// GET /api/parent/bus?student_id=
export async function GET(req: NextRequest) {
  try {
    const session = await getParentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = studentId.safeParse(req.nextUrl.searchParams.get('student_id'))
    if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
    const child = { studentId: id.data, schoolId: session.schoolId }
    if (!await parentOwnsChild(pool, session.parentId, child)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!await schoolHasFeature(child.schoolId, FEATURE)) return NextResponse.json({ enabled: false }, NO_STORE)
    return NextResponse.json({ enabled: true, ...await parentView(pool, child, new Date()) }, NO_STORE)
  } catch (err) {
    console.error('[parent/bus GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
