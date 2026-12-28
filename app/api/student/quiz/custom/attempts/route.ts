import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { asCustomQuizStudent } from '@/lib/customQuiz/routes'
import { createCustomQuiz } from '@/lib/customQuiz/service'

const body = z.object({ chapter_ids: z.array(z.number().int().positive().max(2147483647)).min(1, 'Choose at least one chapter.').max(200, 'Choose fewer chapters.') }).strict()

// POST /api/student/quiz/custom/attempts { chapter_ids } — make a quiz from every bank question of these chapters.
export async function POST(req: NextRequest) {
  return asCustomQuizStudent(req, 'create', async s => {
    const { chapter_ids } = body.parse(await req.json().catch(() => null))
    return createCustomQuiz(s.studentId, s.schoolId, chapter_ids)
  })
}
