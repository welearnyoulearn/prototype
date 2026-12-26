import type { NextRequest } from 'next/server'
import { asCustomQuizStudent, quizIdFrom } from '@/lib/customQuiz/routes'
import { customQuizView } from '@/lib/customQuiz/service'

// GET /api/student/quiz/custom/attempts/[id] — the student's own quiz; right answers only once it is submitted.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asCustomQuizStudent(req, 'view', async s => customQuizView(s.studentId, s.schoolId, await quizIdFrom(params)))
}
