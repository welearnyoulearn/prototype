import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { FEATURE, view } from '@/lib/careers/service'
import { parentOwnsChild } from '@/lib/studentSearch/service'

// Career guidance for one of the parent's children (#661): what the child enjoys, the careers they saved and, in
// Class 9 and 10, the stream options. Read-only. Who can call: a signed-in parent, only for a linked child.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const studentId = z.coerce.number().int().positive()

// GET /api/parent/careers?student_id=
export async function GET(req: NextRequest) {
  try {
    const session = await getParentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = studentId.safeParse(req.nextUrl.searchParams.get('student_id'))
    if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
    const child = { studentId: id.data, schoolId: session.schoolId }
    if (!await parentOwnsChild(pool, session.parentId, child)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!await schoolHasFeature(child.schoolId, FEATURE)) return NextResponse.json({ enabled: false }, NO_STORE)
    const v = await view(pool, child)
    if (!v || !v.inCareerClass) return NextResponse.json({ enabled: true, inCareerClass: false, name: v?.name ?? null }, NO_STORE)
    // The parent sees what the answers point to, not each answer.
    const { answers: _answers, ...rest } = v
    void _answers
    return NextResponse.json({ enabled: true, ...rest }, NO_STORE)
  } catch (err) {
    console.error('[parent/careers GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
