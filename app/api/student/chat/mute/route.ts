import { NextRequest } from 'next/server'
import { handleMute } from '@/lib/teacherChat/routes'

// PUT /api/student/chat/mute { subject, muted } — phone alerts for one teacher and subject
export async function PUT(req: NextRequest) {
  return handleMute(req, 'student')
}
