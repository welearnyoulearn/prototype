import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attendanceDay, quizDayStatus } from './parentDailyReportRules'

const quiz = { opensAt: new Date('2026-10-29T10:00:00Z'), closesAt: new Date('2026-10-29T15:30:00Z') }
const at = (iso: string) => new Date(iso)

test('quiz day status for the parent', () => {
  assert.equal(quizDayStatus({ quiz: null, attempt: null }, at('2026-10-29T12:00:00Z')), 'no_quiz')
  assert.equal(quizDayStatus({ quiz, attempt: null }, at('2026-10-29T09:00:00Z')), 'not_open_yet')
  assert.equal(quizDayStatus({ quiz, attempt: null }, at('2026-10-29T12:00:00Z')), 'not_started')
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'in_progress', isLate: false } }, at('2026-10-29T12:00:00Z')), 'in_progress')
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'submitted', isLate: false } }, at('2026-10-29T12:00:00Z')), 'completed')
  assert.equal(quizDayStatus({ quiz, attempt: null }, at('2026-10-29T15:30:00Z')), 'missed', 'closed and not taken')
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'in_progress', isLate: true } }, at('2026-10-30T12:00:00Z')), 'missed', 'a late attempt still open is not done')
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'submitted', isLate: true } }, at('2026-10-30T12:00:00Z')), 'completed_late')
})

test('a quiz posted after its close was never open, so the child did not miss it', () => {
  const postedLate = { ...quiz, postedLate: true }
  assert.equal(quizDayStatus({ quiz: postedLate, attempt: null }, at('2026-10-29T17:00:00Z')), 'no_quiz')
  assert.equal(quizDayStatus({ quiz: postedLate, attempt: { status: 'submitted', isLate: true, answered: 2, total: 2 } }, at('2026-10-30T12:00:00Z')), 'completed_late', 'taken late anyway: say so')
})

test('a quiz closed with questions left unanswered is not "completed"', () => {
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'submitted', isLate: false, answered: 1, total: 5 } }, at('2026-10-29T16:00:00Z')), 'in_progress')
  assert.equal(quizDayStatus({ quiz, attempt: { status: 'submitted', isLate: false, answered: 5, total: 5 } }, at('2026-10-29T16:00:00Z')), 'completed')
})

test('attendance: one word for the day', () => {
  assert.equal(attendanceDay([]), 'not_marked')
  assert.equal(attendanceDay(['present', 'present']), 'present')
  assert.equal(attendanceDay(['present', 'late']), 'late')
  assert.equal(attendanceDay(['late', 'absent']), 'absent')
  assert.equal(attendanceDay([], { nonWorking: true }), 'holiday', 'a holiday is not "not marked yet"')
  assert.equal(attendanceDay(['absent'], { nonWorking: true }), 'holiday', 'a stray row on a holiday is ignored, as on the Attendance tab')
})
