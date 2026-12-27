import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { TOOLS, type Tool } from '@/lib/stress/rules'
import { recordTool } from '@/lib/stress/service'

// POST /api/student/stress/tool { tool } — counts that the signed-in student opened a calming tool today.
const body = z.object({ tool: z.enum(TOOLS as unknown as [Tool, ...Tool[]]) }).strict()

export async function POST(req: NextRequest) {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await schoolHasFeature(session.schoolId, 'stress-helper')) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED' }, { status: 403 })
    }
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Unknown tool' }, { status: 400 })
    await recordTool(pool, { studentId: session.studentId, schoolId: session.schoolId }, parsed.data.tool)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[student/stress/tool]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
