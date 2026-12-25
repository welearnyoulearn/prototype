import { asStudent } from '@/lib/weeklyTest/routes'
import { overview } from '@/lib/weeklyTest/service'

// GET /api/student/weekly-test — this week's test (state, times, participants) and the student's past tests.
export async function GET() {
  return asStudent('overview', s => overview(s.studentId, s.schoolId))
}
