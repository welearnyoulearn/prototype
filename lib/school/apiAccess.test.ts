import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schoolMayCallApi as may, schoolApiNeed } from './apiAccess'
import { SCHOOL_ROLES } from './roles'

const OLD = ['school_admin', 'principal', 'vice_principal']
const CALLS: [string, string][] = [
  ['POST', '/api/students'], ['PUT', '/api/students/12'], ['POST', '/api/students/promote'], ['POST', '/api/teachers/bulk'],
  ['POST', '/api/attendance'], ['POST', '/api/exams/4/release'], ['POST', '/api/fees/payments'], ['POST', '/api/fees/waivers'],
  ['POST', '/api/fees/structures'], ['GET', '/api/fees/export'], ['GET', '/api/expenses'], ['POST', '/api/announcements'],
  ['GET', '/api/export/marks'], ['GET', '/api/data-export/abc'], ['POST', '/api/feedback/categories'], ['POST', '/api/academic-years/rollover'],
]

test('the first three roles can still make every call they could before', () => {
  for (const role of OLD) for (const [m, p] of CALLS) assert.ok(may(role, p, m), `${role} ${m} ${p}`)
})

test('accountant: fees, expenses and fee reports only', () => {
  assert.ok(may('accountant', '/api/fees/payments', 'POST'))
  assert.ok(may('accountant', '/api/fees/payments/cancel', 'POST'))
  assert.ok(may('accountant', '/api/fees/export', 'GET'))
  assert.ok(may('accountant', '/api/expenses/3', 'PATCH'))
  assert.ok(may('accountant', '/api/students', 'GET'), 'can look up students to collect fees')
  assert.ok(!may('accountant', '/api/fees/waivers', 'POST'), 'no waivers')
  assert.ok(!may('accountant', '/api/fees/structures', 'POST'), 'no fee set-up')
  assert.ok(!may('accountant', '/api/students', 'POST'))
  assert.ok(!may('accountant', '/api/export/attendance', 'GET'))
  assert.ok(!may('accountant', '/api/data-export/x', 'GET'), 'no full exports')
})

test('receptionist: students, fee collection and notices; no waivers or exports', () => {
  assert.ok(may('receptionist', '/api/students', 'POST'))
  assert.ok(may('receptionist', '/api/students/9/reset-credentials', 'POST'))
  assert.ok(may('receptionist', '/api/fees/payments', 'POST'))
  assert.ok(may('receptionist', '/api/announcements/2', 'PATCH'))
  assert.ok(!may('receptionist', '/api/fees/waivers', 'POST'))
  assert.ok(!may('receptionist', '/api/fees/export', 'GET'))
  assert.ok(!may('receptionist', '/api/expenses', 'GET'))
  assert.ok(!may('receptionist', '/api/students/promote', 'POST'))
  assert.ok(!may('receptionist', '/api/exams/1/release', 'POST'))
})

test('academic coordinator: academics; fees view only', () => {
  assert.ok(may('academic_coordinator', '/api/exams/1/release', 'POST'))
  assert.ok(may('academic_coordinator', '/api/attendance', 'PUT'))
  assert.ok(may('academic_coordinator', '/api/syllabus/chapters', 'POST'))
  assert.ok(may('academic_coordinator', '/api/export/marks', 'GET'))
  assert.ok(may('academic_coordinator', '/api/fees/payments', 'GET'), 'can look at fees')
  assert.ok(!may('academic_coordinator', '/api/fees/payments', 'POST'))
  assert.ok(!may('academic_coordinator', '/api/students/3', 'DELETE'))
})

test('everyone signs in, reads notifications and asks for help; nobody unlisted gets a write', () => {
  for (const role of SCHOOL_ROLES) {
    assert.ok(may(role, '/api/auth/change-password', 'POST'))
    assert.ok(may(role, '/api/notifications', 'PUT'))
    assert.ok(may(role, '/api/help/ask', 'POST'))
  }
  for (const role of ['accountant', 'receptionist', 'academic_coordinator']) {
    assert.ok(!may(role, '/api/feedback/settings', 'PATCH'), `${role} unlisted write`)
    assert.ok(!may(role, '/api/school/subscribe', 'POST'), `${role} unlisted write`)
  }
  assert.ok(!may('someone', '/api/students', 'POST'))
  assert.equal(schoolApiNeed('/api/notifications/nudge-teacher', 'POST'), 'academics')
})

test('timetable: academics looks and edits, only the first three roles publish, the office roles stay out (#669)', () => {
  const reads = ['/api/class-timetable', '/api/class-timetable/health', '/api/timetable', '/api/timetable-versions', '/api/school-schedule', '/api/substitutes']
  const publish = ['/api/class-timetable/circulate', '/api/timetable-versions/5/circulate']
  for (const role of [...OLD, 'academic_coordinator']) {
    for (const p of reads) assert.ok(may(role, p, 'GET'), `${role} ${p}`)
    assert.ok(may(role, '/api/class-timetable', 'PUT'), role)
    assert.ok(may(role, '/api/class-timetable/generate', 'POST'), role)
    for (const p of publish) assert.equal(may(role, p, 'POST'), role !== 'academic_coordinator', `${role} ${p}`)
  }
  for (const role of ['accountant', 'receptionist']) {
    for (const p of reads) assert.ok(!may(role, p, 'GET'), `${role} ${p}`)
    for (const p of [...publish, '/api/class-timetable']) assert.ok(!may(role, p, 'POST'), `${role} ${p}`)
  }
})

test('paying a WLYL bill online needs the plan permission (#650)', () => {
  assert.equal(schoolApiNeed('/api/plan/bills/7/pay', 'POST'), 'plan')
  for (const role of ['school_admin', 'principal']) assert.ok(may(role, '/api/plan/bills/7/pay', 'POST'), role)
  for (const role of ['vice_principal', 'accountant', 'receptionist']) assert.ok(!may(role, '/api/plan/bills/7/pay', 'POST'), role)
})

test('only the school admin can change the school’s Cashfree keys (#652)', () => {
  assert.ok(may('school_admin', '/api/fees/cashfree', 'PUT'))
  assert.ok(may('school_admin', '/api/fees/cashfree', 'POST'))
  for (const role of ['principal', 'vice_principal', 'accountant', 'receptionist', 'academic_coordinator']) {
    assert.ok(!may(role, '/api/fees/cashfree', 'PUT'), role)
  }
  assert.ok(may('vice_principal', '/api/fees/structures', 'POST'), 'the rest of fees is unchanged')
})
