import { NextRequest } from 'next/server'
import { handleMute } from '@/lib/teacherChat/routes'

// PUT /api/teacher/chat/mute { subject, muted, student_id } — phone alerts for one student and subject
export async function PUT(req: NextRequest) {
  return handleMute(req, 'teacher')
}
