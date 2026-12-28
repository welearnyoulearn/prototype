import type { NextRequest } from 'next/server'
import { asStudent, testIdFrom } from '@/lib/weeklyTest/routes'
import { submitAttempt } from '@/lib/weeklyTest/service'

// POST /api/student/weekly-test/{id}/submit — finish. 409 after the deadline. The student's own score is then in /results.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asStudent('submit', async s => submitAttempt(s.studentId, s.schoolId, await testIdFrom(params)))
}
