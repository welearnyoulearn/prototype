import { NextRequest } from 'next/server'
import { asParent } from '@/lib/weeklyTest/routes'
import { parentView } from '@/lib/weeklyTest/parents'

// GET /api/parent/weekly-test?student_id= — one of the parent's children: this week's test done or not, and every
// past test with the child's own score, class rank and subjects. Never a classmate's name or score.
export async function GET(req: NextRequest) {
  return asParent(req, 'parent', s => parentView(s.studentId, s.schoolId))
}
