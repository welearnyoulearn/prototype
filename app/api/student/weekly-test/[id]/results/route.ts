import type { NextRequest } from 'next/server'
import { asStudent, testIdFrom } from '@/lib/weeklyTest/routes'
import { results } from '@/lib/weeklyTest/service'

// GET /api/student/weekly-test/{id}/results — the student's own score, subjects and the right answers once
// they have finished, and every classmate's score and rank from Wednesday 7 AM.
// 409 before Wednesday for a student who hasn't finished the test.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asStudent('results', async s => results(s.studentId, s.schoolId, await testIdFrom(params)))
}
