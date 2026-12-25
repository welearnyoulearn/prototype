// Parent Daily Report (#450): the pure rules, so they can be unit-tested without a database.

export type QuizDayStatus =
  | 'no_quiz'       // holiday, weekly off, no topics yet, or the feature started later
  | 'not_open_yet'  // today, before the opening time
  | 'not_started'   // open now, nothing answered yet
  | 'in_progress'   // started, not finished (also: closed with questions left unanswered)
  | 'completed'     // finished before the close
  | 'completed_late'// finished after the close (within the 7 days)
  | 'missed'        // closed and not finished

export type QuizDayInput = {
  /** postedLate: the quiz was created only after its close, so it was never open to the child on time. */
  quiz: { opensAt: Date; closesAt: Date; postedLate?: boolean } | null
  /** answered / total: questions answered out of those drawn; a closed attempt can be finished part-done. */
  attempt: { status: 'in_progress' | 'submitted'; isLate: boolean; answered?: number; total?: number } | null
}

/** Where the child stands with one day's quiz. */
export function quizDayStatus({ quiz, attempt }: QuizDayInput, now: Date): QuizDayStatus {
  if (!quiz) return 'no_quiz'
  // Never open on time and not taken: there was nothing for the child to miss.
  if (quiz.postedLate && !attempt) return 'no_quiz'
  if (attempt?.status === 'submitted') {
    // Finished automatically at the close with questions left unanswered: started, not finished.
    if (attempt.answered !== undefined && attempt.total !== undefined && attempt.answered < attempt.total) return 'in_progress'
    return attempt.isLate ? 'completed_late' : 'completed'
  }
  if (now < quiz.opensAt) return 'not_open_yet'
  if (now >= quiz.closesAt) return 'missed'
  return attempt ? 'in_progress' : 'not_started'
}

export const QUIZ_STATUS_TEXT: Record<QuizDayStatus, string> = {
  no_quiz: 'No quiz this day',
  not_open_yet: 'Not open yet',
  not_started: 'Not started yet',
  in_progress: 'Started, not finished',
  completed: 'Completed ✓',
  completed_late: 'Completed late ✓',
  missed: 'Missed',
}

export type AttendanceDay = 'present' | 'absent' | 'late' | 'not_marked' | 'holiday'

/**
 * One word for the day from the attendance sessions (morning / afternoon …): absent anywhere wins, then late.
 * A holiday or weekly off is never "not marked" or "absent", as on the Attendance tab.
 */
export function attendanceDay(statuses: string[], opts: { nonWorking?: boolean } = {}): AttendanceDay {
  if (opts.nonWorking) return 'holiday'
  if (!statuses.length) return 'not_marked'
  if (statuses.includes('absent')) return 'absent'
  if (statuses.includes('late')) return 'late'
  return 'present'
}

/** How far back a parent can look. */
export const REPORT_MAX_DAYS_BACK = 30
