import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { asStudent, testIdFrom } from '@/lib/weeklyTest/routes'
import { WeeklyTestError, saveAnswer } from '@/lib/weeklyTest/service'

const body = z.object({ question_id: z.number().int().positive(), chosen_index: z.number().int().min(0).max(3) }).strict()

// PUT /api/student/weekly-test/{id}/answers — save or change one answer. 409 after the deadline.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asStudent('answer', async s => {
    const testId = await testIdFrom(params)
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) throw new WeeklyTestError('Invalid request', 400)
    return saveAnswer(s.studentId, s.schoolId, testId, parsed.data.question_id, parsed.data.chosen_index)
  })
}
