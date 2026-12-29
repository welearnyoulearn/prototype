import type { NextRequest } from 'next/server'
import { asCustomQuizStudent } from '@/lib/customQuiz/routes'
import { customQuizOverview } from '@/lib/customQuiz/service'

// GET /api/student/quiz/custom — the subjects and chapters to choose from, and the student's own quizzes.
export async function GET(req: NextRequest) {
  return asCustomQuizStudent(req, 'overview', s => customQuizOverview(s.studentId, s.schoolId))
}
