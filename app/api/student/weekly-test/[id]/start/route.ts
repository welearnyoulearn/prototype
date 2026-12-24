import type { NextRequest } from 'next/server'
import { asStudent, testIdFrom } from '@/lib/weeklyTest/routes'
import { startAttempt } from '@/lib/weeklyTest/service'

// POST /api/student/weekly-test/{id}/start — start or carry on. Returns the questions, never the answer key.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asStudent('start', async s => startAttempt(s.studentId, s.schoolId, await testIdFrom(params)))
}
