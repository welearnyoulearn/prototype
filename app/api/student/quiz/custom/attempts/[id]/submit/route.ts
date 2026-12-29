import type { NextRequest } from 'next/server'
import { asCustomQuizStudent, quizIdFrom } from '@/lib/customQuiz/routes'
import { submitCustomQuiz } from '@/lib/customQuiz/service'

// POST /api/student/quiz/custom/attempts/[id]/submit — mark the quiz. The answers can be read straight after.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asCustomQuizStudent(req, 'submit', async s => submitCustomQuiz(s.studentId, s.schoolId, await quizIdFrom(params)))
}
