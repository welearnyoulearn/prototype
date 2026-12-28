import type { NextRequest } from 'next/server'
import { answerBody } from '@/lib/dailyQuizRoutes'
import { asCustomQuizStudent, badRequest, quizIdFrom } from '@/lib/customQuiz/routes'
import { saveCustomAnswer } from '@/lib/customQuiz/service'

// PUT /api/student/quiz/custom/attempts/[id]/answers { item_id, chosen_index } — save or change one answer.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asCustomQuizStudent(req, 'answer', async s => {
    const id = await quizIdFrom(params)
    const parsed = answerBody.safeParse(await req.json().catch(() => null))
    if (!parsed.success) throw badRequest()
    return saveCustomAnswer(s.studentId, s.schoolId, id, parsed.data.item_id, parsed.data.chosen_index)
  })
}
