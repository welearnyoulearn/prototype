// Shared plumbing for /api/student/quiz/custom/**. Only a signed-in student of a school with the daily quiz gets in,
// and only as themself: there is no parent, teacher or admin route to these quizzes.
import { NextRequest, NextResponse } from 'next/server'
import { NO_STORE, quizActor, quizErrorResponse } from '@/lib/dailyQuizRoutes'
import { DailyQuizError } from '@/lib/dailyQuiz'
import { positiveId } from '@/lib/quizBank'

export async function asCustomQuizStudent(req: NextRequest, where: string, work: (s: { studentId: number; schoolId: number }) => Promise<unknown>): Promise<NextResponse> {
  try {
    const actor = await quizActor(req, 'student')
    if (actor instanceof NextResponse) return actor
    return NextResponse.json(await work(actor), NO_STORE)
  } catch (err) { return quizErrorResponse(err, `custom ${where}`) }
}

export const badRequest = () => new DailyQuizError('Invalid request', 400)

export async function quizIdFrom(params: Promise<{ id: string }>): Promise<number> {
  const id = positiveId((await params).id)
  if (!id) throw badRequest()
  return id
}
