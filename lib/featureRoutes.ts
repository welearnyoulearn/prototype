// Central API entitlement policy. Keep dependency-free for the Edge proxy.
export type ApiFeatureRequirement = { anyOf: readonly string[]; primary: string }

export const CLASS_READ_FEATURES = [
  'class-management', 'attendance', 'curriculum', 'exam-marks', 'library',
  'announcements', 'export', 'year-rollover', 'student-portal', 'parent-portal',
] as const
export const STUDENT_READ_FEATURES = [
  'students', 'class-management', 'attendance', 'exam-marks', 'fee-management',
  'curriculum', 'announcements', 'export', 'year-rollover',
] as const
export const TEACHER_ASSIGNMENT_FEATURES = [
  'staff', 'class-management', 'attendance', 'curriculum', 'exam-marks',
  'library', 'announcements',
] as const

const one = (primary: string): ApiFeatureRequirement => ({ anyOf: [primary], primary })
const any = (primary: string, anyOf: readonly string[]): ApiFeatureRequirement => ({ anyOf, primary })

export function featureRequirementForApiPath(pathname: string, method = 'GET'): ApiFeatureRequirement | null {
  const read = method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD'
  if (/^\/api\/teachers\/[^/]+\/change-password(?:\/|$)/.test(pathname)) return null
  if (/^\/api\/students\/[^/]+\/change-password(?:\/|$)/.test(pathname)) return null

  if (/^\/api\/teachers\/[^/]+\/class-subjects(?:\/|$)/.test(pathname) && read) return any('class-management', TEACHER_ASSIGNMENT_FEATURES)
  if (pathname === '/api/teachers' && read) return any('staff', ['staff', 'class-management'])
  if (pathname === '/api/teachers' || pathname.startsWith('/api/teachers/')) return one('staff')

  if (/^\/api\/students\/[^/]+\/exams(?:\/|$)/.test(pathname)) return one('exam-marks')
  if (pathname === '/api/students/promote' || pathname.startsWith('/api/students/promote/')) return one('year-rollover')
  if ((pathname === '/api/students' || pathname.startsWith('/api/students/')) && read) return any('students', STUDENT_READ_FEATURES)
  if (pathname === '/api/students' || pathname.startsWith('/api/students/')) return one('students')

  if ((pathname === '/api/classes' || pathname.startsWith('/api/classes/')) && read) return any('class-management', CLASS_READ_FEATURES)
  if (/^\/api\/classes\/[^/]+\/broadcast(?:\/|$)/.test(pathname)) return one('announcements')
  if (pathname === '/api/classes' || pathname.startsWith('/api/classes/')) return one('class-management')

  if (pathname.startsWith('/api/fees/') || pathname === '/api/fees' || pathname.startsWith('/api/parent/fees')) return one('fee-management')
  if (pathname.startsWith('/api/expenses')) return one('expenses')
  if (pathname.startsWith('/api/student/newspaper')) return one('daily-newspaper')
  // Parent search routes check for themselves, so withdrawing consent works even after a school switches it off.
  if (pathname.startsWith('/api/student/search')) return one('student-search')
  if (pathname.startsWith('/api/student/games')) return one('student-games')
  if (pathname.startsWith('/api/student/mood') || pathname.startsWith('/api/parent/mood')) return one('mood-checkin')
  if (pathname.startsWith('/api/student/stress') || pathname.startsWith('/api/parent/stress')) return one('stress-helper')
  // Experts (#666): only finding and paying are gated. A family keeps its bookings, cancels, payment checks and class
  // links even if the school later switches a feature off, because they paid for them.
  // /api/parent/experts lists psychologists, tutors (doubt sessions) or career counsellors (#671) and checks the kind's own feature.
  if (pathname === '/api/parent/experts') return any('expert-sessions', ['expert-sessions', 'tuitions', 'careers'])
  if (pathname === '/api/school/expert-sessions') return one('expert-sessions')
  if (pathname === '/api/parent/tuitions' || pathname === '/api/parent/tuitions/pay') return one('tuitions')
  if (pathname.startsWith('/api/student/rewards') || pathname.startsWith('/api/parent/rewards') || pathname.startsWith('/api/school/rewards')) return one('rewards-marketplace')
  if (pathname.startsWith('/api/student/careers') || pathname.startsWith('/api/parent/careers')) return one('careers')
  // WhatsApp credits (#696). Buying credits (/api/plan/whatsapp) checks the feature itself, so a locked school can still pay.
  if (pathname.startsWith('/api/school/whatsapp')) return one('whatsapp-messaging')
  if (pathname.startsWith('/api/school/bus') || pathname.startsWith('/api/teacher/bus') || pathname.startsWith('/api/parent/bus')) return one('bus-tracking')
  if (pathname.startsWith('/api/attendance') || pathname.startsWith('/api/parent/attendance') || pathname.startsWith('/api/student/attendance')) return one('attendance')
  if (pathname.startsWith('/api/exams') || pathname.startsWith('/api/exam-notification-settings') || pathname.startsWith('/api/export/marks')) return one('exam-marks')
  if (pathname.startsWith('/api/export/attendance')) return one('attendance')
  if (pathname.startsWith('/api/school/subjects/materials')) return any('curriculum', ['curriculum', 'library'])
  if (pathname.startsWith('/api/syllabus') || pathname.startsWith('/api/school/custom/') || pathname.startsWith('/api/school/subjects')) return one('curriculum')
  if (pathname.startsWith('/api/school/library') || pathname.startsWith('/api/textbooks')) return one('library')
  if (pathname === '/api/materials/file') return null // checks library or AI Pro itself: tutor source chips need only AI Pro
  if (pathname.startsWith('/api/materials/')) return any('library', ['library', 'feedback-management'])
  // '/api/timetable' also covers /api/timetable-modes and /api/timetable-versions.
  if (['/api/class-timetable', '/api/timetable', '/api/parent/timetable', '/api/substitutes', '/api/schedule-templates', '/api/school-schedule', '/api/teacher-availability'].some(p => pathname.startsWith(p))) return one('class-timetable')
  if (pathname.startsWith('/api/school-calendar')) return one('calendar')
  if (pathname.startsWith('/api/data-export')) return one('export')
  if (pathname.startsWith('/api/feedback/') && !pathname.startsWith('/api/feedback/resolve') && !pathname.startsWith('/api/feedback/submit') && !pathname.startsWith('/api/feedback/voice-upload-url')) return one('feedback-management')
  if (pathname.startsWith('/api/announcements')) return one('announcements')
  if (pathname.startsWith('/api/academic-years/rollover')) return one('year-rollover')
  if (pathname.startsWith('/api/teacher/quiz-bank') || pathname.startsWith('/api/student/quiz') || pathname.startsWith('/api/parent/quiz') || pathname.startsWith('/api/school/quiz-report')) return one('daily-quiz')
  if (pathname.startsWith('/api/student/weekly-test') || pathname.startsWith('/api/parent/weekly-test')) return one('weekly-test')
  if (pathname.startsWith('/api/student/doubts') || pathname.startsWith('/api/parent/doubts') || pathname.startsWith('/api/teacher/doubts') || pathname.startsWith('/api/school/doubts-report')) return one('student-doubts')
  if (['student', 'parent', 'teacher', 'school'].some(portal => pathname === `/api/${portal}/chat` || pathname.startsWith(`/api/${portal}/chat/`))) return one('teacher-chat')
  return null
}

export function featureForApiPath(pathname: string): string | null {
  return featureRequirementForApiPath(pathname)?.primary ?? null
}

export const GATED_FEATURE_KEYS = [
  'staff', 'students', 'class-management', 'attendance', 'curriculum', 'exam-marks',
  'library', 'announcements', 'export', 'year-rollover', 'fee-management',
  'expenses', 'calendar', 'feedback-management', 'daily-quiz', 'student-doubts', 'teacher-chat', 'weekly-test', 'class-timetable',
] as const

// The plan feature a notification belongs to, from its type. A notification for a feature the school's
// plan does not include is neither pushed (lib/push.ts) nor listed in the bell (GET /api/notifications),
// so a downgrade stops every reminder and alert for that feature at once. null = not tied to a feature
// (support tickets, birthdays, account messages) and always delivered.
export function featureForNotificationType(type: string | null | undefined): string | null {
  if (!type) return null
  if (type.startsWith('exam_') || type.startsWith('marks_') || type.startsWith('ack_')) return 'exam-marks'
  if (type.startsWith('fee_') || type.startsWith('payment')) return 'fee-management'
  if (type.startsWith('doubt_')) return 'student-doubts'
  if (type.startsWith('chat_')) return 'teacher-chat'
  if (type.startsWith('quiz_') || type === 'daily_quiz') return 'daily-quiz'
  if (type.startsWith('newspaper') || type === 'daily_newspaper') return 'daily-newspaper'
  if (type.startsWith('syllabus_')) return 'curriculum'
  if (type.startsWith('game')) return 'student-games'
  if (type.startsWith('mood_')) return 'mood-checkin'
  if (type.startsWith('stress_')) return 'stress-helper'
  if (type.startsWith('expert_tuition_')) return 'tuitions'
  if (type.startsWith('expert_')) return 'expert-sessions'
  if (type.startsWith('feedback_')) return 'feedback-management'
  if (type.startsWith('announcement') || type === 'teacher_broadcast') return 'announcements'
  if (type.startsWith('calendar_') || type.startsWith('event_')) return 'calendar'
  if (type.startsWith('timetable') || type.startsWith('substitute_') || type === 'period_delay') return 'class-timetable'
  if (type.startsWith('attendance') || type.includes('absent')) return 'attendance'
  return null
}
