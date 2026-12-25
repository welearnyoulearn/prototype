import type { NextRequest } from 'next/server'
import { asStudent, testIdFrom } from '@/lib/weeklyTest/routes'
import { results } from '@/lib/weeklyTest/service'

// GET /api/student/weekly-test/{id}/results — every classmate's score and rank, from Thursday 7 AM. 409 before that.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asStudent('results', async s => results(s.studentId, s.schoolId, await testIdFrom(params)))
}
