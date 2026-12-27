import { test } from 'node:test'
import assert from 'node:assert/strict'
import { featureForApiPath, featureForNotificationType, GATED_FEATURE_KEYS } from './featureRoutes'

test('every timetable route needs the class-timetable switch', () => {
  for (const path of [
    '/api/class-timetable', '/api/class-timetable/generate', '/api/timetable', '/api/timetable-modes',
    '/api/timetable-versions/5/circulate', '/api/parent/timetable', '/api/substitutes', '/api/schedule-templates',
    '/api/school-schedule', '/api/teacher-availability',
  ]) assert.equal(featureForApiPath(path), 'class-timetable', path)
  assert.ok((GATED_FEATURE_KEYS as readonly string[]).includes('class-timetable'))
})

test('neighbouring routes keep their own switch', () => {
  assert.equal(featureForApiPath('/api/school-calendar'), 'calendar')
  assert.equal(featureForApiPath('/api/exams/schedule'), 'exam-marks')
  assert.equal(featureForApiPath('/api/parent/attendance'), 'attendance')
})

test('timetable notifications follow the same switch', () => {
  for (const type of ['timetable', 'substitute_needed', 'substitute_assigned', 'period_delay']) assert.equal(featureForNotificationType(type), 'class-timetable', type)
  assert.equal(featureForNotificationType('attendance_absent'), 'attendance')
})
