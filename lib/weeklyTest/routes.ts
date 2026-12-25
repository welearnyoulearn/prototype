// Shared plumbing for /api/student/weekly-test/** and /api/parent/weekly-test: who is asking, and how errors are answered.
import { NextRequest, NextResponse } from 'next/server'
import { getStudentSession, schoolHasFeature } from '../auth'
import { quizActor } from '../dailyQuizRoutes'
import { cached } from '../ttlCache'
import { positiveId } from '../quizBank'
import { WeeklyTestError } from './service'

export const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } }

function errorResponse(err: unknown, where: string): NextResponse {
  if (err instanceof WeeklyTestError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
  console.error(`[weekly-test] ${where}`, err)
  return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
}

/** Runs `work` for the signed-in student of a school that has the feature. The student is never taken from the request. */
export async function asStudent(where: string, work: (s: { studentId: number; schoolId: number }) => Promise<unknown>): Promise<NextResponse> {
  try {
    const s = await getStudentSession()
    if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await cached(`feature:${s.schoolId}:weekly-test`, 60_000, () => schoolHasFeature(s.schoolId, 'weekly-test'))) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: 'weekly-test' }, { status: 403 })
    }
    return NextResponse.json(await work({ studentId: s.studentId, schoolId: s.schoolId }), NO_STORE)
  } catch (err) { return errorResponse(err, where) }
}

/** Runs `work` for one of the signed-in parent's own children (?student_id=), checked as the Daily Quiz does. */
export async function asParent(req: NextRequest, where: string, work: (s: { studentId: number; schoolId: number }) => Promise<unknown>): Promise<NextResponse> {
  try {
    const actor = await quizActor(req, 'parent', 'weekly-test')
    return actor instanceof NextResponse ? actor : NextResponse.json(await work(actor), NO_STORE)
  } catch (err) { return errorResponse(err, where) }
}

export async function testIdFrom(params: Promise<{ id: string }>): Promise<number> {
  const id = positiveId((await params).id)
  if (!id) throw new WeeklyTestError('Invalid request', 400)
  return id
}
