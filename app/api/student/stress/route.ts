import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { CAUSES, MAX_ANSWER, QUESTIONS, type Cause } from '@/lib/stress/rules'
import { saveCheck, studentView } from '@/lib/stress/service'

// Stress helper (#665), student side. GET: today's check and the last 7 days. POST: save today's check.
// Who can call: the signed-in student, for themselves. With the school's feature off, GET answers { enabled: false }.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const check = z.object({
  answers: z.array(z.number().int().min(0).max(MAX_ANSWER)).length(QUESTIONS.length),
  causes: z.array(z.enum(CAUSES as unknown as [Cause, ...Cause[]])).max(CAUSES.length).default([]),
}).strict()

const failed = (err: unknown) => {
  console.error('[student/stress]', err)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

export async function GET() {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const child = { studentId: session.studentId, schoolId: session.schoolId }
    if (!await schoolHasFeature(session.schoolId, 'stress-helper')) return NextResponse.json({ enabled: false }, NO_STORE)
    return NextResponse.json({ enabled: true, ...await studentView(pool, child) }, NO_STORE)
  } catch (err) { return failed(err) }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await schoolHasFeature(session.schoolId, 'stress-helper')) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED' }, { status: 403 })
    }
    const parsed = check.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Answer every question with a value from 0 to 4' }, { status: 400 })
    const saved = await saveCheck(pool, { studentId: session.studentId, schoolId: session.schoolId }, parsed.data.answers, parsed.data.causes)
    // The child is not told whether a parent alert went out, only that parents see a level per day (said on screen).
    return NextResponse.json({ day: saved.day, score: saved.score, level: saved.level, label: saved.label, tools: saved.tools }, NO_STORE)
  } catch (err) { return failed(err) }
}
